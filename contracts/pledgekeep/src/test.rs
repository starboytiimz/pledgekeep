#![cfg(test)]

extern crate std;

use super::*;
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
    (client, token_id, token, token_admin)
}

#[test]
fn test_completed_goal_refunds_owner() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 10_000);

    let (client, token_id, token, token_admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let charity = Address::generate(&env);

    token_admin.mint(&owner, &100_0000000);
    let id = client.create_pledge(
        &owner,
        &referee,
        &charity,
        &token_id,
        &50_0000000,
        &String::from_str(&env, "Run 3x/week"),
        &3,
        &20_000,
    );
    assert_eq!(id, 1);
    assert_eq!(token.balance(&owner), 50_0000000);

    // Early refund fails before 3 check-ins
    assert_eq!(
        client.try_claim_refund(&id),
        Err(Ok(PledgeError::GoalNotCompleted))
    );

    client.record_checkin(&id, &1);
    client.record_checkin(&id, &2);
    client.record_checkin(&id, &3);

    let refunded = client.claim_refund(&id);
    assert_eq!(refunded, 50_0000000);
    assert_eq!(token.balance(&owner), 100_0000000);
    assert_eq!(client.get_pledge(&id).status, PledgeStatus::Completed);
}

#[test]
fn test_missed_deadline_forfeits_stake_to_recipient() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 10_000);

    let (client, token_id, token, token_admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let charity = Address::generate(&env);

    token_admin.mint(&owner, &100_0000000);
    let id = client.create_pledge(
        &owner,
        &referee,
        &charity,
        &token_id,
        &40_0000000,
        &String::from_str(&env, "Ship daily"),
        &5,
        &15_000,
    );

    // Cannot forfeit before deadline
    assert_eq!(
        client.try_settle_forfeit(&id),
        Err(Ok(PledgeError::DeadlineNotReached))
    );

    client.record_checkin(&id, &1); // Only 1 of 5
    env.ledger().with_mut(|l| l.timestamp = 15_001);

    // Late check-in must be rejected
    assert_eq!(
        client.try_record_checkin(&id, &1),
        Err(Ok(PledgeError::DeadlinePassed))
    );

    let forfeited = client.settle_forfeit(&id);
    assert_eq!(forfeited, 40_0000000);
    assert_eq!(token.balance(&charity), 40_0000000);
    assert_eq!(client.get_pledge(&id).status, PledgeStatus::Forfeited);
}

#[test]
fn test_owner_cannot_be_own_referee() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 10_000);

    let (client, token_id, _token, token_admin) = setup(&env);
    let owner = Address::generate(&env);
    let charity = Address::generate(&env);
    token_admin.mint(&owner, &50_0000000);

    let res = client.try_create_pledge(
        &owner,
        &owner,
        &charity,
        &token_id,
        &25_0000000,
        &String::from_str(&env, "Self-verify"),
        &1,
        &20_000,
    );
    assert_eq!(res, Err(Ok(PledgeError::RefereeCannotBeOwner)));
}

#[test]
fn test_owner_pledge_listing_and_proof_hash_checkin() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 10_000);

    let (client, token_id, _token, token_admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let charity = Address::generate(&env);
    token_admin.mint(&owner, &100_0000000);

    let id = client.create_pledge(
        &owner,
        &referee,
        &charity,
        &token_id,
        &30_0000000,
        &String::from_str(&env, "Read 30m daily"),
        &2,
        &25_000,
    );
    let owned = client.list_owner_pledges(&owner);
    assert_eq!(owned.len(), 1);
    assert_eq!(owned.get(0), Some(id));

    let proof = BytesN::from_array(&env, &[0xAB; 32]);
    let count = client.record_checkin_with_proof(&id, &1, &proof);
    assert_eq!(count, 1);
    assert_eq!(client.get_pledge(&id).last_proof_hash, Some(proof));
}

#[test]
fn test_extend_deadline_update_referee_and_forfeitable_query() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 10_000);

    let (client, token_id, _token, token_admin) = setup(&env);
    let owner = Address::generate(&env);
    let ref1 = Address::generate(&env);
    let ref2 = Address::generate(&env);
    let charity = Address::generate(&env);
    token_admin.mint(&owner, &100_0000000);

    let id = client.create_pledge(
        &owner,
        &ref1,
        &charity,
        &token_id,
        &25_0000000,
        &String::from_str(&env, "Gym 4x"),
        &4,
        &20_000,
    );
    assert_eq!(client.remaining_checkins(&id), 4);
    assert!(!client.is_forfeitable(&id));

    // Shortening deadline rejected
    assert_eq!(
        client.try_extend_deadline(&id, &19_000),
        Err(Ok(PledgeError::InvalidDeadline))
    );
    assert_eq!(client.extend_deadline(&id, &30_000), 30_000);

    client.update_referee(&id, &ref2);
    assert_eq!(client.get_pledge(&id).referee, ref2);

    // Past extended deadline -> forfeitable
    env.ledger().with_mut(|l| l.timestamp = 30_001);
    assert!(client.is_forfeitable(&id));
}

#[test]
fn test_cancel_unstarted_pledge_and_block_after_checkin() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 10_000);

    let (client, token_id, token, token_admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let charity = Address::generate(&env);
    token_admin.mint(&owner, &100_0000000);

    let id1 = client.create_pledge(
        &owner,
        &referee,
        &charity,
        &token_id,
        &20_0000000,
        &String::from_str(&env, "Cancelable"),
        &3,
        &20_000,
    );
    let returned = client.cancel_unstarted_pledge(&id1);
    assert_eq!(returned, 20_0000000);
    assert_eq!(token.balance(&owner), 100_0000000);

    let id2 = client.create_pledge(
        &owner,
        &referee,
        &charity,
        &token_id,
        &20_0000000,
        &String::from_str(&env, "Started"),
        &3,
        &20_000,
    );
    let new_charity = Address::generate(&env);
    client.update_forfeit_recipient(&id2, &new_charity);
    client.record_checkin(&id2, &1);
    assert_eq!(
        client.try_cancel_unstarted_pledge(&id2),
        Err(Ok(PledgeError::TermsLocked))
    );

    assert_eq!(client.get_pledge(&id2).forfeit_recipient, new_charity);
    assert!(client.is_active(&id2));
    assert!(!client.is_active(&id1));
    assert_eq!(client.owner_pledge_count(&owner), 2);
}

#[test]
#[should_panic(expected = "HostError: Error(Auth, InvalidAction)")]
fn test_auth_failure_unauthorized_record_checkin_panics() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 10_000);
    let (client, token_id, _token, token_admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let charity = Address::generate(&env);
    token_admin.mint(&owner, &50_0000000);
    let id = client.create_pledge(
        &owner,
        &referee,
        &charity,
        &token_id,
        &25_0000000,
        &String::from_str(&env, "Run 5k"),
        &3,
        &20_000,
    );

    // Clear mocked auths so Soroban host enforces referee.require_auth()
    env.set_auths(&[]);
    client.record_checkin(&id, &1);
}

#[test]
#[should_panic(expected = "HostError: Error(Auth, InvalidAction)")]
fn test_auth_failure_unauthorized_claim_refund_panics() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 10_000);
    let (client, token_id, _token, token_admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let charity = Address::generate(&env);
    token_admin.mint(&owner, &50_0000000);
    let id = client.create_pledge(
        &owner,
        &referee,
        &charity,
        &token_id,
        &25_0000000,
        &String::from_str(&env, "Read"),
        &1,
        &20_000,
    );
    client.record_checkin(&id, &1);

    env.set_auths(&[]);
    client.claim_refund(&id);
}

#[test]
#[should_panic(expected = "HostError: Error(Auth, InvalidAction)")]
fn test_auth_failure_unauthorized_update_referee_panics() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 10_000);
    let (client, token_id, _token, token_admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let new_ref = Address::generate(&env);
    let charity = Address::generate(&env);
    token_admin.mint(&owner, &50_0000000);
    let id = client.create_pledge(
        &owner,
        &referee,
        &charity,
        &token_id,
        &25_0000000,
        &String::from_str(&env, "Code"),
        &2,
        &20_000,
    );

    env.set_auths(&[]);
    client.update_referee(&id, &new_ref);
}

#[test]
fn test_contract_events_emitted_and_invalid_pledge_inputs_rejected() {
    use soroban_sdk::testutils::Events;

    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 50_000);

    let (client, token_id, _token, token_admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let charity = Address::generate(&env);
    token_admin.mint(&owner, &100_0000000);

    // Zero stake rejected
    assert_eq!(
        client.try_create_pledge(
            &owner,
            &referee,
            &charity,
            &token_id,
            &0,
            &String::from_str(&env, "Zero"),
            &3,
            &60_000
        ),
        Err(Ok(PledgeError::InvalidStake))
    );
    // Past deadline rejected
    assert_eq!(
        client.try_create_pledge(
            &owner,
            &referee,
            &charity,
            &token_id,
            &10_0000000,
            &String::from_str(&env, "Past"),
            &3,
            &40_000
        ),
        Err(Ok(PledgeError::InvalidDeadline))
    );
    // Valid pledge emits typed #[contractevent] records
    let id = client.create_pledge(
        &owner,
        &referee,
        &charity,
        &token_id,
        &10_0000000,
        &String::from_str(&env, "Valid"),
        &1,
        &60_000,
    );
    client.record_checkin(&id, &1);
    client.claim_refund(&id);
    assert!(!env.events().all().events().is_empty());
}

#[test]
fn invalid_terms_move_no_stake_and_leave_the_owner_index_empty() {
    let env = Env::default();
    env.ledger().set_timestamp(100);
    env.mock_all_auths();
    let (client, asset, token, admin) = setup(&env);
    let (owner, referee, recipient) = (
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    );
    admin.mint(&owner, &100);
    let create = |stake, title: String, target, deadline| {
        client.try_create_pledge(
            &owner, &referee, &recipient, &asset, &stake, &title, &target, &deadline,
        )
    };
    let title = String::from_str(&env, "Study");
    for stake in [i128::MIN, 0, i128::from(i64::MAX) + 1, i128::MAX] {
        assert_eq!(
            create(stake, title.clone(), 1, 200),
            Err(Ok(PledgeError::InvalidStake))
        );
    }
    for target in [0, 101, u32::MAX] {
        assert_eq!(
            create(1, title.clone(), target, 200),
            Err(Ok(PledgeError::InvalidGoalTarget))
        );
    }
    for deadline in [100, 101 + MAX_DURATION, u64::MAX] {
        assert_eq!(
            create(1, title.clone(), 1, deadline),
            Err(Ok(PledgeError::InvalidDeadline))
        );
    }
    for invalid in ["", " \n\t", "\u{3000}", &"é".repeat(61)] {
        assert_eq!(
            create(1, String::from_str(&env, invalid), 1, 200),
            Err(Ok(PledgeError::InvalidTitle))
        );
    }
    assert_eq!(
        client.try_create_pledge(
            &owner,
            &referee,
            &client.address,
            &asset,
            &1,
            &title,
            &1,
            &200
        ),
        Err(Ok(PledgeError::InvalidParty))
    );
    assert_eq!(
        client.try_create_pledge(&owner, &referee, &referee, &asset, &1, &title, &1, &200),
        Err(Ok(PledgeError::InvalidParty))
    );
    assert_eq!(token.balance(&owner), 100);
    assert_eq!(token.balance(&client.address), 0);
    assert_eq!(client.total_pledges(), 0);
    assert_eq!(client.owner_pledge_count(&owner), 0);
}

#[test]
fn test_completed_pledge_cannot_be_forfeited_or_checked_in_again() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(100);
    let (client, asset, token, admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let recipient = Address::generate(&env);
    admin.mint(&owner, &100);
    let id = client.create_pledge(
        &owner,
        &referee,
        &recipient,
        &asset,
        &100,
        &String::from_str(&env, "Goal"),
        &1,
        &200,
    );
    assert_eq!(token.balance(&client.address), 100);
    assert_eq!(token.balance(&owner), 0);

    env.ledger().set_timestamp(200);
    assert_eq!(
        client.try_settle_forfeit(&id),
        Err(Ok(PledgeError::DeadlineNotReached))
    );
    assert_eq!(client.record_checkin(&id, &1), 1);
    assert_eq!(
        client.try_record_checkin(&id, &1),
        Err(Ok(PledgeError::GoalAlreadyCompleted))
    );
    assert_eq!(
        client.try_record_checkin_with_proof(&id, &1, &BytesN::from_array(&env, &[1; 32])),
        Err(Ok(PledgeError::GoalAlreadyCompleted))
    );
    env.ledger().set_timestamp(201);
    assert_eq!(
        client.try_settle_forfeit(&id),
        Err(Ok(PledgeError::GoalAlreadyCompleted))
    );
    assert_eq!(token.balance(&recipient), 0);
    assert_eq!(client.claim_refund(&id), 100);
    assert_eq!(
        client.try_claim_refund(&id),
        Err(Ok(PledgeError::PledgeNotActive))
    );
    assert_eq!(token.balance(&client.address), 0);
    assert_eq!(token.balance(&owner), 100);
}

#[test]
fn test_wrong_asset_and_failed_custody_leave_no_record() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(100);
    let (client, asset, token, admin) = setup(&env);
    let alternate = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let recipient = Address::generate(&env);
    let title = String::from_str(&env, "Goal");
    admin.mint(&owner, &50);
    assert_eq!(
        client.try_create_pledge(&owner, &referee, &recipient, &alternate, &10, &title, &1, &200),
        Err(Ok(PledgeError::InvalidAsset))
    );
    assert_eq!(
        client.try_create_pledge(&owner, &referee, &owner, &asset, &10, &title, &1, &200),
        Err(Ok(PledgeError::InvalidParty))
    );
    assert_eq!(
        client.try_create_pledge(&owner, &referee, &recipient, &asset, &10, &title, &101, &200),
        Err(Ok(PledgeError::InvalidGoalTarget))
    );
    assert_eq!(
        client.try_create_pledge(
            &owner,
            &referee,
            &recipient,
            &asset,
            &10,
            &title,
            &1,
            &(101 + MAX_DURATION)
        ),
        Err(Ok(PledgeError::InvalidDeadline))
    );
    assert_eq!(
        client.try_create_pledge(
            &owner,
            &referee,
            &recipient,
            &asset,
            &10,
            &String::from_str(&env, "  "),
            &1,
            &200
        ),
        Err(Ok(PledgeError::InvalidTitle))
    );

    let issuer = Address::from_string(&String::from_str(&env, TESTNET_USDC_ISSUER));
    assert_eq!(
        client.try_create_pledge(&owner, &referee, &issuer, &asset, &10, &title, &1, &200),
        Err(Ok(PledgeError::RecipientCannotReceive))
    );
    admin.set_authorized(&recipient, &false);
    assert_eq!(
        client.try_create_pledge(&owner, &referee, &recipient, &asset, &10, &title, &1, &200),
        Err(Ok(PledgeError::RecipientCannotReceive))
    );
    admin.set_authorized(&recipient, &true);
    assert!(client
        .try_create_pledge(&owner, &referee, &recipient, &asset, &100, &title, &1, &200)
        .is_err());

    assert_eq!(client.total_pledges(), 0);
    assert_eq!(client.owner_pledge_count(&owner), 0);
    assert_eq!(token.balance(&owner), 50);
    assert_eq!(token.balance(&client.address), 0);
}

#[test]
#[should_panic(expected = "Error(Contract, #10)")]
fn test_testnet_constructor_rejects_another_sac() {
    let env = Env::default();
    let asset = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let network_id = env
        .crypto()
        .sha256(&Bytes::from_slice(&env, TESTNET_PASSPHRASE));
    env.ledger().set_network_id(network_id.to_array());
    env.register(PledgeKeepContract, (&asset,));
}

#[test]
fn test_owner_alone_cannot_cancel_or_change_terms() {
    use soroban_sdk::{
        testutils::{MockAuth, MockAuthInvoke},
        IntoVal,
    };

    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(100);
    let (client, asset, token, admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let recipient = Address::generate(&env);
    let alternate = Address::generate(&env);
    admin.mint(&owner, &50);
    let id = client.create_pledge(
        &owner,
        &referee,
        &recipient,
        &asset,
        &50,
        &String::from_str(&env, "Goal"),
        &1,
        &200,
    );
    for (name, args) in [
        ("cancel_unstarted_pledge", (&id,).into_val(&env)),
        ("extend_deadline", (&id, &210u64).into_val(&env)),
        ("update_referee", (&id, &alternate).into_val(&env)),
        ("update_forfeit_recipient", (&id, &alternate).into_val(&env)),
    ] {
        let invocation = MockAuthInvoke {
            contract: &client.address,
            fn_name: name,
            args,
            sub_invokes: &[],
        };
        let auths = [MockAuth {
            address: &owner,
            invoke: &invocation,
        }];
        let attempt = client.mock_auths(&auths);
        let denied = match name {
            "cancel_unstarted_pledge" => attempt.try_cancel_unstarted_pledge(&id).is_err(),
            "extend_deadline" => attempt.try_extend_deadline(&id, &210).is_err(),
            "update_referee" => attempt.try_update_referee(&id, &alternate).is_err(),
            _ => attempt
                .try_update_forfeit_recipient(&id, &alternate)
                .is_err(),
        };
        assert!(denied, "{name}");
    }

    env.mock_all_auths();
    assert_eq!(
        client.try_extend_deadline(&id, &(101 + MAX_DURATION)),
        Err(Ok(PledgeError::InvalidDeadline))
    );
    env.ledger().set_timestamp(201);
    assert_eq!(
        client.try_extend_deadline(&id, &210),
        Err(Ok(PledgeError::DeadlinePassed))
    );
    assert_eq!(
        client.try_cancel_unstarted_pledge(&id),
        Err(Ok(PledgeError::DeadlinePassed))
    );
    assert_eq!(
        client.try_update_forfeit_recipient(&id, &alternate),
        Err(Ok(PledgeError::DeadlinePassed))
    );
    assert_eq!(
        client.try_update_referee(&id, &alternate),
        Err(Ok(PledgeError::DeadlinePassed))
    );
    let pledge = client.get_pledge(&id);
    assert_eq!(
        (pledge.deadline, pledge.referee, pledge.forfeit_recipient),
        (200, referee, recipient)
    );
    assert_eq!(token.balance(&client.address), 50);
}

#[test]
fn test_frozen_recipient_does_not_consume_the_pledge() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, asset, token, admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let recipient = Address::generate(&env);
    admin.mint(&owner, &50);
    let id = client.create_pledge(
        &owner,
        &referee,
        &recipient,
        &asset,
        &50,
        &String::from_str(&env, "Goal"),
        &1,
        &200,
    );
    admin.set_authorized(&recipient, &false);
    env.ledger().set_timestamp(201);
    assert!(client.try_settle_forfeit(&id).is_err());
    assert_eq!(client.get_pledge(&id).status, PledgeStatus::Active);
    assert_eq!(token.balance(&client.address), 50);
    admin.set_authorized(&recipient, &true);

    env.set_auths(&[]);
    assert_eq!(client.settle_forfeit(&id), 50);
    assert!(env.auths().is_empty());
    assert_eq!(
        client.try_claim_refund(&id),
        Err(Ok(PledgeError::PledgeNotActive))
    );
    assert_eq!(
        client.try_settle_forfeit(&id),
        Err(Ok(PledgeError::PledgeNotActive))
    );
    assert_eq!(token.balance(&recipient), 50);
    assert_eq!(token.balance(&client.address), 0);
    assert_eq!(token.balance(&owner), 0);
}

#[test]
fn test_checkin_and_maintenance_renew_storage_but_reads_do_not() {
    use soroban_sdk::testutils::storage::{Instance, Persistent};

    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|ledger| {
        ledger.sequence_number = 1;
        ledger.timestamp = 100;
        ledger.max_entry_ttl = TTL_EXTEND_TO + 1;
    });
    let (client, asset, _token, admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let recipient = Address::generate(&env);
    let title = String::from_str(&env, "Goal");
    admin.mint(&owner, &100);
    let first = client.create_pledge(
        &owner,
        &referee,
        &recipient,
        &asset,
        &20,
        &title,
        &2,
        &(100 + MAX_DURATION),
    );
    let second = client.create_pledge(
        &owner,
        &referee,
        &recipient,
        &asset,
        &30,
        &title,
        &2,
        &(100 + MAX_DURATION),
    );
    let ttls = || {
        env.as_contract(&client.address, || {
            let storage = env.storage();
            (
                storage.persistent().get_ttl(&DataKey::Pledge(first)),
                storage
                    .persistent()
                    .get_ttl(&DataKey::OwnerPledges(owner.clone())),
                storage.instance().get_ttl(),
            )
        })
    };
    assert_eq!(ttls(), (TTL_EXTEND_TO, TTL_EXTEND_TO, TTL_EXTEND_TO));
    env.ledger()
        .set_sequence_number(TTL_EXTEND_TO - TTL_THRESHOLD + 2);
    let aged = TTL_THRESHOLD - 1;
    assert_eq!(client.get_pledge(&first).completed_checkins, 0);
    assert_eq!(
        client.list_owner_pledges(&owner),
        soroban_sdk::vec![&env, first, second]
    );
    assert_eq!(ttls(), (aged, aged, aged));
    client.record_checkin(&first, &1);
    assert_eq!(ttls(), (TTL_EXTEND_TO, TTL_EXTEND_TO, TTL_EXTEND_TO));

    env.ledger().set_sequence_number(TTL_EXTEND_TO - 10);
    env.ledger().set_timestamp(101 + MAX_DURATION);
    env.set_auths(&[]);
    client.maintain_pledge(&second);
    assert_eq!(client.settle_forfeit(&first), 20);
    assert_eq!(client.settle_forfeit(&second), 30);
    assert_eq!(client.total_pledges(), 2);
}

#[test]
fn test_attestation_events_keep_previous_commitments_and_identity() {
    use soroban_sdk::{
        testutils::Events,
        xdr::{ContractEventBody, ScVal},
    };

    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(100);
    let (client, asset, _token, admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let recipient = Address::generate(&env);
    admin.mint(&owner, &50);
    let id = client.create_pledge(
        &owner,
        &referee,
        &recipient,
        &asset,
        &50,
        &String::from_str(&env, "Goal"),
        &3,
        &200,
    );
    let first = BytesN::from_array(&env, &[1; 32]);
    let second = BytesN::from_array(&env, &[2; 32]);
    assert_eq!(
        client.try_record_checkin(&id, &2),
        Err(Ok(PledgeError::UnexpectedCheckinSequence))
    );
    let expected = |count, timestamp, proof| ProofCheckinRecorded {
        pledge_id: id,
        completed_checkins: count,
        referee: referee.clone(),
        timestamp,
        proof_hash: proof,
    };
    let mut previous_event = None;
    for (count, timestamp, hash) in [(1, 111, first.clone()), (2, 112, second.clone())] {
        env.ledger().set_timestamp(timestamp);
        client.record_checkin_with_proof(&id, &count, &hash);
        let log = env.events().all();
        let event = log.events().iter().last().unwrap();
        let ContractEventBody::V0(body) = &event.body;
        let want = expected(count, timestamp, hash.clone());
        assert!(body.topics.contains(&ScVal::U64(want.pledge_id)));
        let ScVal::Map(Some(data)) = &body.data else {
            panic!("expected a named event payload")
        };
        let field = |name: &str| {
            data.iter().find(|entry| {
            matches!(&entry.key, ScVal::Symbol(symbol) if symbol.0.as_slice() == name.as_bytes())
        }).map(|entry| &entry.val).unwrap()
        };
        assert_eq!(
            field("completed_checkins"),
            &ScVal::U32(want.completed_checkins)
        );
        assert_eq!(field("timestamp"), &ScVal::U64(want.timestamp));
        assert_eq!(field("referee"), &ScVal::Address(want.referee.into()));
        assert_eq!(
            field("proof_hash"),
            &ScVal::Bytes(want.proof_hash.to_array().to_vec().try_into().unwrap())
        );
        assert_ne!(previous_event.as_ref(), Some(event));
        previous_event = Some(event.clone());
    }
    assert_eq!(
        client.try_record_checkin(&id, &2),
        Err(Ok(PledgeError::UnexpectedCheckinSequence))
    );
    assert_eq!(
        client.try_record_checkin_with_proof(&id, &3, &first),
        Err(Ok(PledgeError::DuplicateProof))
    );
    assert_eq!(client.get_pledge(&id).completed_checkins, 2);
    assert_eq!(client.get_pledge(&id).proof_hashes.len(), 2);
    client.record_checkin(&id, &3);
    assert_eq!(client.get_pledge(&id).last_proof_hash, Some(second));
    assert_eq!(
        client.try_update_referee(&id, &Address::generate(&env)),
        Err(Ok(PledgeError::TermsLocked))
    );
}

#[test]
#[ignore = "run by scripts/verify-all.sh against the optimized WASM build"]
fn wasm_flagship_settlement_matrix() {
    use soroban_sdk::testutils::{Deployer, MockAuth, MockAuthInvoke};
    use soroban_sdk::IntoVal;

    let wasm = optimized_wasm();
    let env = Env::default();
    env.ledger().with_mut(|ledger| {
        ledger.sequence_number = 1;
        ledger.timestamp = 1_000;
        ledger.max_entry_ttl = TTL_EXTEND_TO + 1;
    });
    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    let asset = sac.address();
    let contract = env.register(&wasm[..], (&asset,));
    let client = PledgeKeepContractClient::new(&env, &contract);
    let token = TokenClient::new(&env, &asset);
    let admin = StellarAssetClient::new(&env, &asset);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let recipient = Address::generate(&env);
    let stake = 100i128;

    for target in 1..=3u32 {
        for achieved in 0..=target {
            let start = env.ledger().timestamp();
            let deadline = start + 100;
            env.mock_all_auths();
            admin.mint(&owner, &stake);
            let id = client.create_pledge(
                &owner,
                &referee,
                &recipient,
                &asset,
                &stake,
                &String::from_str(&env, "WASM lifecycle"),
                &target,
                &deadline,
            );
            assert_eq!(token.balance(&owner), 0);
            assert_eq!(token.balance(&contract), stake);
            assert_eq!(client.get_pledge_view(&id).0.required_checkins, target);

            env.set_auths(&[]);
            assert!(client.try_record_checkin(&id, &1).is_err());
            assert_eq!(client.get_pledge(&id).completed_checkins, 0);
            assert_eq!(
                client.try_claim_refund(&id),
                Err(Ok(PledgeError::GoalNotCompleted))
            );
            for next in 1..=achieved {
                assert_eq!(
                    client
                        .mock_auths(&[MockAuth {
                            address: &referee,
                            invoke: &MockAuthInvoke {
                                contract: &contract,
                                fn_name: "record_checkin",
                                args: (&id, &next).into_val(&env),
                                sub_invokes: &[]
                            },
                        }])
                        .record_checkin(&id, &next),
                    next
                );
            }

            env.ledger().set_timestamp(deadline + 1);
            env.set_auths(&[]);
            let recipient_before = token.balance(&recipient);
            if achieved == target {
                assert_eq!(
                    client.try_settle_forfeit(&id),
                    Err(Ok(PledgeError::GoalAlreadyCompleted))
                );
                assert!(client.try_claim_refund(&id).is_err());
                assert_eq!(
                    client
                        .mock_auths(&[MockAuth {
                            address: &owner,
                            invoke: &MockAuthInvoke {
                                contract: &contract,
                                fn_name: "claim_refund",
                                args: (&id,).into_val(&env),
                                sub_invokes: &[]
                            },
                        }])
                        .claim_refund(&id),
                    stake
                );
                assert_eq!(client.get_pledge(&id).status, PledgeStatus::Completed);
                assert_eq!(token.balance(&owner), stake);
                assert_eq!(token.balance(&recipient), recipient_before);
                env.mock_all_auths();
                token.burn(&owner, &stake);
            } else {
                if target == 2 && achieved == 1 {
                    env.mock_all_auths();
                    admin.set_authorized(&recipient, &false);
                    env.set_auths(&[]);
                    assert!(client.try_settle_forfeit(&id).is_err());
                    assert_eq!(client.get_pledge(&id).status, PledgeStatus::Active);
                    assert_eq!(client.get_pledge(&id).forfeit_recipient, recipient);
                    assert_eq!(token.balance(&contract), stake);
                    env.mock_all_auths();
                    admin.set_authorized(&recipient, &true);
                    env.set_auths(&[]);
                }
                assert_eq!(client.settle_forfeit(&id), stake);
                assert!(env.auths().is_empty());
                assert_eq!(client.get_pledge(&id).status, PledgeStatus::Forfeited);
                assert_eq!(token.balance(&owner), 0);
                assert_eq!(token.balance(&recipient) - recipient_before, stake);
            }
            env.set_auths(&[]);
            assert_eq!(
                client.try_settle_forfeit(&id),
                Err(Ok(PledgeError::PledgeNotActive))
            );
            assert_eq!(
                client.try_claim_refund(&id),
                Err(Ok(PledgeError::PledgeNotActive))
            );
            assert_eq!(token.balance(&contract), 0);
        }
    }
    assert_eq!(client.owner_pledge_count(&owner), 9);
    env.ledger()
        .set_sequence_number(TTL_EXTEND_TO - TTL_THRESHOLD + 2);
    assert_eq!(
        env.deployer().get_contract_code_ttl(&contract),
        TTL_THRESHOLD - 1
    );
    client.maintain_pledge(&1);
    assert_eq!(
        env.deployer().get_contract_code_ttl(&contract),
        TTL_EXTEND_TO
    );
}

fn optimized_wasm() -> std::vec::Vec<u8> {
    let path = std::env::var("PLEDGEKEEP_WASM")
        .expect("PLEDGEKEEP_WASM must point to the optimized artifact");
    std::fs::read(path).expect("read optimized WASM")
}

#[test]
#[ignore = "run by scripts/verify-all.sh against the optimized WASM build"]
fn wasm_archived_pledges_restore_with_original_state() {
    use soroban_env_host::{
        budget::Budget,
        e2e_invoke::{invoke_host_function_in_recording_mode, RecordingInvocationAuthMode},
    };
    use soroban_sdk::{
        testutils::{storage::Persistent, Deployer},
        xdr::{
            AccountId, HostFunction, InvokeContractArgs, LedgerKey, PublicKey, ScAddress, ScVal,
            Uint256,
        },
        IntoVal, TryFromVal,
    };
    use std::rc::Rc;

    let env = Env::default();
    env.ledger().set_sequence_number(1);
    env.ledger().set_timestamp(100);
    env.mock_all_auths();
    let asset = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let contract = env.register(&optimized_wasm()[..], (&asset,));
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let recipient = Address::generate(&env);
    let client = PledgeKeepContractClient::new(&env, &contract);
    StellarAssetClient::new(&env, &asset).mint(&owner, &30);
    let create = |stake| {
        client.create_pledge(
            &owner,
            &referee,
            &recipient,
            &asset,
            &stake,
            &String::from_str(&env, "Archival"),
            &1,
            &200,
        )
    };
    let terminal = create(10);
    let active = create(20);
    env.ledger().set_timestamp(201);
    env.set_auths(&[]);
    assert_eq!(client.settle_forfeit(&terminal), 10);

    let mut snapshot = env.to_ledger_snapshot();
    snapshot.sequence_number = 2 + TTL_EXTEND_TO;
    snapshot.timestamp = u64::from(snapshot.sequence_number) + 201;
    let contract_sc: ScAddress = contract.clone().into();
    let storage_key = |key: DataKey| {
        let value: soroban_sdk::Val = key.into_val(&env);
        ScVal::try_from_val(&env, &value).unwrap()
    };
    let keys = [
        ScVal::LedgerKeyContractInstance,
        storage_key(DataKey::Pledge(active)),
        storage_key(DataKey::OwnerPledges(owner.clone())),
        storage_key(DataKey::Pledge(terminal)),
    ];
    for key in &keys {
        assert!(snapshot.entries().into_iter().any(|(entry, (_, ttl))| {
            matches!(entry.as_ref(), LedgerKey::ContractData(data)
                if data.contract == contract_sc && &data.key == key)
                && ttl.is_some_and(|ttl| ttl < snapshot.sequence_number)
        }));
    }

    let simulation = invoke_host_function_in_recording_mode(
        &Budget::default(),
        false,
        &HostFunction::InvokeContract(InvokeContractArgs {
            contract_address: contract_sc.clone(),
            function_name: "settle_forfeit".try_into().unwrap(),
            args: std::vec![ScVal::U64(active)].try_into().unwrap(),
        }),
        &AccountId(PublicKey::PublicKeyTypeEd25519(Uint256([7; 32]))),
        RecordingInvocationAuthMode::Enforcing(std::vec![]),
        snapshot.ledger_info(),
        Rc::new(snapshot.clone()),
        [0; 32],
        &mut std::vec![],
    )
    .unwrap();
    assert!(simulation.invoke_result.is_ok());
    let restored = || {
        simulation
            .restored_rw_entry_indices
            .iter()
            .map(|index| &simulation.resources.footprint.read_write[*index as usize])
    };
    for key in &keys[..3] {
        assert!(
            restored().any(|entry| matches!(entry, LedgerKey::ContractData(data)
            if data.contract == contract_sc && &data.key == key))
        );
    }
    assert!(restored().any(|entry| matches!(entry, LedgerKey::ContractCode(_))));

    let restored_env = Env::from_ledger_snapshot(snapshot);
    let address = |account: Address| {
        let value = ScVal::Address(account.into());
        Address::try_from_val(&restored_env, &value).unwrap()
    };
    let (contract, asset, owner, recipient) = (
        address(contract),
        address(asset),
        address(owner),
        address(recipient),
    );
    let client = PledgeKeepContractClient::new(&restored_env, &contract);
    let token = TokenClient::new(&restored_env, &asset);
    assert_eq!(
        client.try_settle_forfeit(&terminal),
        Err(Ok(PledgeError::PledgeNotActive))
    );
    assert_eq!(token.balance(&recipient), 10);
    assert_eq!(token.balance(&contract), 20);
    assert_eq!(client.settle_forfeit(&active), 20);
    assert_eq!(
        client.try_settle_forfeit(&active),
        Err(Ok(PledgeError::PledgeNotActive))
    );
    assert_eq!(token.balance(&recipient), 30);
    assert_eq!(token.balance(&contract), 0);
    assert_eq!(token.balance(&owner), 0);
    assert_eq!(client.total_pledges(), 2);
    assert_eq!(
        client.list_owner_pledges(&owner),
        soroban_sdk::vec![&restored_env, terminal, active]
    );
    assert_eq!(client.get_pledge(&terminal).status, PledgeStatus::Forfeited);
    assert_eq!(client.get_pledge(&active).forfeit_recipient, recipient);
    assert_eq!(
        restored_env.deployer().get_contract_code_ttl(&contract),
        TTL_EXTEND_TO
    );
    restored_env.as_contract(&contract, || {
        assert_eq!(
            restored_env
                .storage()
                .persistent()
                .get_ttl(&DataKey::Pledge(active)),
            TTL_EXTEND_TO
        );
    });
}

#[test]
#[should_panic(expected = "Error(Contract, #17)")]
fn constructor_rejects_unsupported_network() {
    let env = Env::default();
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    env.ledger().set_network_id([1; 32]);
    env.register(PledgeKeepContract, (&sac.address(),));
}

#[test]
fn deadline_requires_storage_coverage_before_taking_funds() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(100);
    env.ledger().set_max_entry_ttl(100_000);
    let (client, asset, token, admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let recipient = Address::generate(&env);
    let title = String::from_str(&env, "Study");
    admin.mint(&owner, &50);
    let due = 100 + MAX_DURATION;
    assert_eq!(
        client.try_create_pledge(&owner, &referee, &recipient, &asset, &50, &title, &1, &due),
        Err(Ok(PledgeError::InsufficientStorageLifetime))
    );
    assert_eq!(token.balance(&owner), 50);
    assert_eq!(client.total_pledges(), 0);
    let id = client.create_pledge(&owner, &referee, &recipient, &asset, &50, &title, &1, &200);
    assert_eq!(
        client.try_extend_deadline(&id, &due),
        Err(Ok(PledgeError::InsufficientStorageLifetime))
    );
    assert_eq!(client.get_pledge(&id).deadline, 200);
}

#[test]
fn concurrent_stakes_survive_max_duration_and_terminal_records_remain_readable() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_sequence_number(1);
    env.ledger().set_timestamp(100);
    let (client, asset, token, admin) = setup(&env);
    let owner = Address::generate(&env);
    let referee = Address::generate(&env);
    let recipient = Address::generate(&env);
    let title = String::from_str(&env, "Study");
    admin.mint(&owner, &90);
    let deadline = 100 + MAX_DURATION;
    let one = client.create_pledge(
        &owner, &referee, &recipient, &asset, &40, &title, &1, &deadline,
    );
    let two = client.create_pledge(
        &owner, &referee, &recipient, &asset, &50, &title, &1, &deadline,
    );
    env.ledger().set_sequence_number(1 + MAX_DURATION as u32);
    env.ledger().set_timestamp(deadline);
    client.record_checkin(&one, &1);
    assert_eq!(client.claim_refund(&one), 40);
    assert_eq!(token.balance(&client.address), 50);
    env.ledger().set_sequence_number(1 + TTL_THRESHOLD);
    env.ledger().set_timestamp(deadline + SETTLEMENT_GRACE);
    env.set_auths(&[]);
    assert_eq!(client.settle_forfeit(&two), 50);
    assert_eq!(token.balance(&recipient), 50);
    assert_eq!(token.balance(&owner), 40);
    assert_eq!(token.balance(&client.address), 0);
    env.ledger().set_sequence_number(TTL_EXTEND_TO + 2);
    assert_eq!(
        client.list_owner_pledges(&owner),
        soroban_sdk::vec![&env, one, two]
    );
    assert_eq!(client.get_pledge(&one).status, PledgeStatus::Completed);
    assert_eq!(client.get_pledge(&two).status, PledgeStatus::Forfeited);
}

#[test]
fn owner_limit_counts_terminal_pledges_after_index_restoration() {
    let env = Env::default();
    env.ledger().set_sequence_number(1);
    env.ledger().set_timestamp(100);
    env.mock_all_auths();
    let (client, asset, token, admin) = setup(&env);
    let (owner, referee, recipient) = (
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    );
    admin.mint(&owner, &1);
    let title = String::from_str(&env, "Study");
    for id in 1..=u64::from(MAX_OWNER_PLEDGES) {
        assert_eq!(
            client.create_pledge(&owner, &referee, &recipient, &asset, &1, &title, &1, &200),
            id
        );
        assert_eq!(client.cancel_unstarted_pledge(&id), 1);
    }
    let new_pledge = |deadline| {
        client.try_create_pledge(
            &owner, &referee, &recipient, &asset, &1, &title, &1, &deadline,
        )
    };
    assert_eq!(new_pledge(200), Err(Ok(PledgeError::OwnerPledgeLimit)));
    env.ledger().set_sequence_number(TTL_EXTEND_TO + 2);
    let now = u64::from(env.ledger().sequence()) + 100;
    env.ledger().set_timestamp(now);
    assert_eq!(
        new_pledge(now + 100),
        Err(Ok(PledgeError::OwnerPledgeLimit))
    );
    assert_eq!(client.owner_pledge_count(&owner), MAX_OWNER_PLEDGES);
    assert_eq!(client.get_pledge(&1).status, PledgeStatus::Canceled);
    assert_eq!(token.balance(&owner), 1);
    assert_eq!(token.balance(&client.address), 0);
}

#[test]
fn owner_authorizes_custody_and_only_current_referee_can_attest() {
    use soroban_sdk::{
        testutils::{MockAuth, MockAuthInvoke},
        IntoVal,
    };

    let env = Env::default();
    let (client, asset, token, admin) = setup(&env);
    let owner = Address::generate(&env);
    let old = Address::generate(&env);
    let new = Address::generate(&env);
    let recipient = Address::generate(&env);
    let goal = String::from_str(&env, "Goal");
    env.mock_all_auths();
    admin.mint(&owner, &100);
    env.set_auths(&[]);
    assert!(client
        .try_create_pledge(&owner, &old, &recipient, &asset, &50, &goal, &2, &100)
        .is_err());
    assert_eq!(token.balance(&owner), 100);
    assert_eq!(client.total_pledges(), 0);

    let debit = MockAuthInvoke {
        contract: &asset,
        fn_name: "transfer",
        args: (&owner, &client.address, 50i128).into_val(&env),
        sub_invokes: &[],
    };
    let create = MockAuthInvoke {
        contract: &client.address,
        fn_name: "create_pledge",
        args: (
            &owner, &old, &recipient, &asset, 50i128, &goal, 2u32, 100u64,
        )
            .into_val(&env),
        sub_invokes: &[debit],
    };
    let id = client
        .mock_auths(&[MockAuth {
            address: &owner,
            invoke: &create,
        }])
        .create_pledge(&owner, &old, &recipient, &asset, &50, &goal, &2, &100);
    assert_eq!(token.balance(&client.address), 50);
    let change = MockAuthInvoke {
        contract: &client.address,
        fn_name: "update_referee",
        args: (&id, &new).into_val(&env),
        sub_invokes: &[],
    };
    for pair in [[&owner, &old], [&old, &recipient], [&owner, &recipient]] {
        let approvals = pair.map(|address| MockAuth {
            address,
            invoke: &change,
        });
        assert!(client
            .mock_auths(&approvals)
            .try_update_referee(&id, &new)
            .is_err());
        assert_eq!(client.get_pledge(&id).referee, old);
    }
    let approvals = [&owner, &old, &recipient].map(|address| MockAuth {
        address,
        invoke: &change,
    });
    client.mock_auths(&approvals).update_referee(&id, &new);
    let proof = BytesN::from_array(&env, &[7; 32]);
    let attest = MockAuthInvoke {
        contract: &client.address,
        fn_name: "record_checkin_with_proof",
        args: (&id, 1u32, &proof).into_val(&env),
        sub_invokes: &[],
    };
    for wrong_signer in [&old, &owner] {
        assert!(client
            .mock_auths(&[MockAuth {
                address: wrong_signer,
                invoke: &attest
            }])
            .try_record_checkin_with_proof(&id, &1, &proof)
            .is_err());
    }
    assert_eq!(client.get_pledge(&id).last_proof_hash, None);
    assert_eq!(
        client
            .mock_auths(&[MockAuth {
                address: &new,
                invoke: &attest
            }])
            .record_checkin_with_proof(&id, &1, &proof),
        1
    );
}
