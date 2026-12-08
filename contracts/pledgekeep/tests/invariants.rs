use pledgekeep::{
    errors::PledgeError, types::PledgeStatus, PledgeKeepContract, PledgeKeepContractClient,
};
use soroban_sdk::{
    testutils::{Address as _, IssuerFlags, Ledger},
    token::{Client as TokenClient, StellarAssetClient},
    Address, Env, String,
};

fn setup(
    env: &Env,
) -> (
    PledgeKeepContractClient<'_>,
    Address,
    Address,
    TokenClient<'_>,
    StellarAssetClient<'_>,
) {
    let issuer = Address::generate(env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    let token_id = sac.address();
    let token = TokenClient::new(env, &token_id);
    let token_admin = StellarAssetClient::new(env, &token_id);

    let contract_id = env.register(PledgeKeepContract, (&token_id,));
    let client = PledgeKeepContractClient::new(env, &contract_id);
    (client, contract_id, token_id, token, token_admin)
}

#[test]
fn invariant_token_conservation_across_multi_pledge_outcomes() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 10_000);

    let (client, contract_id, token_id, token, token_admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let recipient = Address::generate(&env);

    let total_minted = 100_0000000_i128;
    token_admin.mint(&owner, &total_minted);

    let check_conservation = |expected_escrow: i128| {
        let escrow = token.balance(&contract_id);
        assert_eq!(escrow, expected_escrow);
        assert_eq!(
            token.balance(&owner) + token.balance(&recipient) + escrow,
            total_minted
        );
    };

    // Pledge 1: will complete & refund (30)
    let p1 = client.create_pledge(
        &owner,
        &referee,
        &recipient,
        &token_id,
        &30_0000000,
        &String::from_str(&env, "Complete me"),
        &2,
        &20_000,
    );
    check_conservation(30_0000000);

    // Pledge 2: will cancel unstarted (25)
    let p2 = client.create_pledge(
        &owner,
        &referee,
        &recipient,
        &token_id,
        &25_0000000,
        &String::from_str(&env, "Cancel me"),
        &3,
        &25_000,
    );
    check_conservation(55_0000000);

    // Pledge 3: will forfeit after deadline (45)
    let p3 = client.create_pledge(
        &owner,
        &referee,
        &recipient,
        &token_id,
        &45_0000000,
        &String::from_str(&env, "Forfeit me"),
        &2,
        &30_000,
    );
    check_conservation(100_0000000);
    assert_eq!(client.total_pledges(), 3);
    assert_eq!(client.owner_pledge_count(&owner), 3);

    // Cancel p2 before any check-ins -> returns 25 to owner
    assert_eq!(client.cancel_unstarted_pledge(&p2), 25_0000000);
    check_conservation(75_0000000);
    assert_eq!(client.get_pledge(&p2).status, PledgeStatus::Canceled);

    // Complete and refund p1 -> returns 30 to owner
    client.record_checkin(&p1, &1);
    client.record_checkin(&p1, &2);
    assert_eq!(client.claim_refund(&p1), 30_0000000);
    check_conservation(45_0000000);
    assert_eq!(client.get_pledge(&p1).status, PledgeStatus::Completed);

    // Advance past p3 deadline and settle forfeit -> transfers 45 to recipient
    env.ledger().with_mut(|l| l.timestamp = 30_001);
    assert_eq!(client.settle_forfeit(&p3), 45_0000000);
    check_conservation(0);
    assert_eq!(client.get_pledge(&p3).status, PledgeStatus::Forfeited);
    assert_eq!(token.balance(&owner), 55_0000000);
    assert_eq!(token.balance(&recipient), 45_0000000);
}

#[test]
fn invariant_terminal_states_are_immutable() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 10_000);

    let (client, contract_id, token_id, token, token_admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let recipient = Address::generate(&env);
    let other = Address::generate(&env);

    token_admin.mint(&owner, &90_0000000);

    let p_completed = client.create_pledge(
        &owner,
        &referee,
        &recipient,
        &token_id,
        &30_0000000,
        &String::from_str(&env, "Refunded"),
        &1,
        &20_000,
    );
    client.record_checkin(&p_completed, &1);
    client.claim_refund(&p_completed);

    let p_canceled = client.create_pledge(
        &owner,
        &referee,
        &recipient,
        &token_id,
        &30_0000000,
        &String::from_str(&env, "Canceled"),
        &1,
        &20_000,
    );
    client.cancel_unstarted_pledge(&p_canceled);

    let p_forfeited = client.create_pledge(
        &owner,
        &referee,
        &recipient,
        &token_id,
        &30_0000000,
        &String::from_str(&env, "Forfeited"),
        &1,
        &20_000,
    );
    env.ledger().with_mut(|l| l.timestamp = 20_001);
    client.settle_forfeit(&p_forfeited);

    let owner_bal = token.balance(&owner);
    let recipient_bal = token.balance(&recipient);
    let escrow_bal = token.balance(&contract_id);

    for (id, expected_status) in [
        (p_completed, PledgeStatus::Completed),
        (p_canceled, PledgeStatus::Canceled),
        (p_forfeited, PledgeStatus::Forfeited),
    ] {
        assert!(!client.is_active(&id));
        assert!(!client.is_forfeitable(&id));
        assert!(client.try_record_checkin(&id, &1).is_err());
        assert!(client.try_claim_refund(&id).is_err());
        assert!(client.try_settle_forfeit(&id).is_err());
        assert!(client.try_cancel_unstarted_pledge(&id).is_err());
        assert!(client.try_extend_deadline(&id, &25_000).is_err());
        assert!(client.try_update_referee(&id, &other).is_err());
        assert!(client.try_update_forfeit_recipient(&id, &other).is_err());
        assert_eq!(client.get_pledge(&id).status, expected_status);
    }

    assert_eq!(token.balance(&owner), owner_bal);
    assert_eq!(token.balance(&recipient), recipient_bal);
    assert_eq!(token.balance(&contract_id), escrow_bal);
}

#[test]
fn invariant_exact_deadline_and_sequence_boundaries() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 10_000);

    let (client, _contract_id, token_id, _token, token_admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let recipient = Address::generate(&env);
    token_admin.mint(&owner, &50_0000000);

    let id = client.create_pledge(
        &owner,
        &referee,
        &recipient,
        &token_id,
        &50_0000000,
        &String::from_str(&env, "Exact boundary"),
        &3,
        &20_000,
    );

    // Wrong check-in sequence (0 or 2 before 1) must be rejected
    assert!(client.try_record_checkin(&id, &0).is_err());
    assert!(client.try_record_checkin(&id, &2).is_err());
    assert_eq!(client.remaining_checkins(&id), 3);

    // Valid check-in 1 succeeds; replaying 1 fails
    assert_eq!(client.record_checkin(&id, &1), 1);
    assert!(client.try_record_checkin(&id, &1).is_err());
    assert_eq!(client.remaining_checkins(&id), 2);

    // At exact deadline (20_000): forfeit is NOT yet allowed
    env.ledger().with_mut(|l| l.timestamp = 20_000);
    assert!(!client.is_forfeitable(&id));
    assert_eq!(
        client.try_settle_forfeit(&id),
        Err(Ok(PledgeError::DeadlineNotReached))
    );

    // One second past deadline (20_001): forfeit succeeds
    env.ledger().with_mut(|l| l.timestamp = 20_001);
    assert!(client.is_forfeitable(&id));
    assert_eq!(client.settle_forfeit(&id), 50_0000000);
}

#[test]
fn invariant_invalid_creation_inputs_never_mutate_state_or_balance() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 10_000);

    let (client, contract_id, token_id, token, token_admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let recipient = Address::generate(&env);
    let initial = 100_0000000_i128;
    token_admin.mint(&owner, &initial);

    let title = String::from_str(&env, "Valid title");
    let blank = String::from_str(&env, "   ");

    assert_eq!(
        client.try_create_pledge(&owner, &referee, &recipient, &token_id, &0, &title, &1, &20_000),
        Err(Ok(PledgeError::InvalidStake))
    );
    assert_eq!(
        client.try_create_pledge(&owner, &referee, &recipient, &token_id, &-5, &title, &1, &20_000),
        Err(Ok(PledgeError::InvalidStake))
    );
    assert_eq!(
        client.try_create_pledge(&owner, &referee, &recipient, &token_id, &10, &title, &0, &20_000),
        Err(Ok(PledgeError::InvalidGoalTarget))
    );
    assert_eq!(
        client
            .try_create_pledge(&owner, &referee, &recipient, &token_id, &10, &title, &101, &20_000),
        Err(Ok(PledgeError::InvalidGoalTarget))
    );
    assert_eq!(
        client.try_create_pledge(&owner, &referee, &recipient, &token_id, &10, &title, &1, &10_000),
        Err(Ok(PledgeError::InvalidDeadline))
    );
    assert_eq!(
        client.try_create_pledge(
            &owner,
            &referee,
            &recipient,
            &token_id,
            &10,
            &title,
            &1,
            &(10_000 + 7 * 86_400 + 1)
        ),
        Err(Ok(PledgeError::InvalidDeadline))
    );
    assert_eq!(
        client.try_create_pledge(&owner, &owner, &recipient, &token_id, &10, &title, &1, &20_000),
        Err(Ok(PledgeError::RefereeCannotBeOwner))
    );
    assert_eq!(
        client.try_create_pledge(&owner, &referee, &owner, &token_id, &10, &title, &1, &20_000),
        Err(Ok(PledgeError::InvalidParty))
    );
    assert_eq!(
        client.try_create_pledge(&owner, &referee, &recipient, &token_id, &10, &blank, &1, &20_000),
        Err(Ok(PledgeError::InvalidTitle))
    );

    assert_eq!(client.total_pledges(), 0);
    assert_eq!(token.balance(&owner), initial);
    assert_eq!(token.balance(&contract_id), 0);
}
