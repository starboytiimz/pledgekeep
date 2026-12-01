#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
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
    let token_id = sac.address();
    let token = TokenClient::new(env, &token_id);
    let token_admin = StellarAssetClient::new(env, &token_id);

    let contract_id = env.register(PledgeKeepContract, ());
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

    client.record_checkin(&id);
    client.record_checkin(&id);
    client.record_checkin(&id);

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

    client.record_checkin(&id); // Only 1 of 5
    env.ledger().with_mut(|l| l.timestamp = 15_001);

    // Late check-in must be rejected
    assert_eq!(
        client.try_record_checkin(&id),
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
    let count = client.record_checkin_with_proof(&id, &proof);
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
    client.record_checkin(&id2);
    assert_eq!(
        client.try_cancel_unstarted_pledge(&id2),
        Err(Ok(PledgeError::PledgeNotActive))
    );

    let new_charity = Address::generate(&env);
    client.update_forfeit_recipient(&id2, &new_charity);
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
    client.record_checkin(&id);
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
    client.record_checkin(&id);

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
        client.try_create_pledge(&owner, &referee, &charity, &token_id, &0, &String::from_str(&env, "Zero"), &3, &60_000),
        Err(Ok(PledgeError::InvalidStake))
    );
    // Past deadline rejected
    assert_eq!(
        client.try_create_pledge(&owner, &referee, &charity, &token_id, &10_0000000, &String::from_str(&env, "Past"), &3, &40_000),
        Err(Ok(PledgeError::InvalidDeadline))
    );
    // Valid pledge emits typed #[contractevent] records
    let id = client.create_pledge(&owner, &referee, &charity, &token_id, &10_0000000, &String::from_str(&env, "Valid"), &1, &60_000);
    client.record_checkin(&id);
    client.claim_refund(&id);
    assert!(!env.events().all().events().is_empty());
}
