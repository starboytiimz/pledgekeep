#![no_std]

pub mod errors;
pub mod events;
pub mod types;

#[cfg(test)]
mod test;

use errors::PledgeError;
use events::{
    CheckinRecorded, DeadlineExtended, ForfeitRecipientUpdated, PledgeCanceled, PledgeCreated,
    PledgeForfeited, PledgeRefunded, ProofCheckinRecorded, RefereeUpdated,
};
use soroban_sdk::{contract, contractimpl, token, Address, BytesN, Env, String, Vec};
use types::{DataKey, Pledge, PledgeStatus};

const TTL_THRESHOLD: u32 = 50_000;
const TTL_EXTEND_TO: u32 = 200_000;

#[contract]
pub struct PledgeKeepContract;

#[contractimpl]
impl PledgeKeepContract {
    /// Lock USDC into a personal accountability pledge verified by a chosen `referee`.
    #[allow(clippy::too_many_arguments)]
    pub fn create_pledge(
        env: Env,
        owner: Address,
        referee: Address,
        forfeit_recipient: Address,
        token: Address,
        stake: i128,
        title: String,
        required_checkins: u32,
        deadline: u64,
    ) -> Result<u64, PledgeError> {
        if stake <= 0 {
            return Err(PledgeError::InvalidStake);
        }
        if required_checkins == 0 {
            return Err(PledgeError::InvalidGoalTarget);
        }
        if deadline <= env.ledger().timestamp() {
            return Err(PledgeError::InvalidDeadline);
        }
        if owner == referee {
            return Err(PledgeError::RefereeCannotBeOwner);
        }

        owner.require_auth();

        let client = token::Client::new(&env, &token);
        client.transfer(&owner, &env.current_contract_address(), &stake);

        let id: u64 = env.storage().instance().get(&DataKey::NextId).unwrap_or(1);
        env.storage().instance().set(&DataKey::NextId, &(id + 1));

        let pledge = Pledge {
            id,
            owner: owner.clone(),
            referee: referee.clone(),
            forfeit_recipient,
            token,
            stake,
            title,
            required_checkins,
            completed_checkins: 0,
            deadline,
            status: PledgeStatus::Active,
            last_proof_hash: None,
        };

        env.storage().persistent().set(&DataKey::Pledge(id), &pledge);
        env.storage()
            .persistent()
            .extend_ttl(&DataKey::Pledge(id), TTL_THRESHOLD, TTL_EXTEND_TO);

        let owner_key = DataKey::OwnerPledges(owner.clone());
        let mut ids: Vec<u64> = env
            .storage()
            .persistent()
            .get(&owner_key)
            .unwrap_or_else(|| Vec::new(&env));
        ids.push_back(id);
        env.storage().persistent().set(&owner_key, &ids);
        env.storage()
            .persistent()
            .extend_ttl(&owner_key, TTL_THRESHOLD, TTL_EXTEND_TO);

        PledgeCreated {
            pledge_id: id,
            owner,
            stake,
        }
        .publish(&env);
        Ok(id)
    }

    /// Referee attests a verified goal check-in on-chain.
    pub fn record_checkin(env: Env, pledge_id: u64) -> Result<u32, PledgeError> {
        let key = DataKey::Pledge(pledge_id);
        let mut pledge: Pledge = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(PledgeError::PledgeNotFound)?;

        if pledge.status != PledgeStatus::Active {
            return Err(PledgeError::PledgeNotActive);
        }
        if env.ledger().timestamp() > pledge.deadline {
            return Err(PledgeError::DeadlinePassed);
        }

        pledge.referee.require_auth();
        pledge.completed_checkins = pledge.completed_checkins.saturating_add(1);

        env.storage().persistent().set(&key, &pledge);
        CheckinRecorded {
            pledge_id,
            completed_checkins: pledge.completed_checkins,
        }
        .publish(&env);
        Ok(pledge.completed_checkins)
    }

    /// Fetch a pledge by ID.
    pub fn get_pledge(env: Env, pledge_id: u64) -> Result<Pledge, PledgeError> {
        env.storage()
            .persistent()
            .get(&DataKey::Pledge(pledge_id))
            .ok_or(PledgeError::PledgeNotFound)
    }

    /// Return total number of pledges created.
    pub fn total_pledges(env: Env) -> u64 {
        let next_id: u64 = env.storage().instance().get(&DataKey::NextId).unwrap_or(1);
        next_id.saturating_sub(1)
    }

    /// Reclaim 100% of staked USDC once required referee-verified check-ins are met.
    pub fn claim_refund(env: Env, pledge_id: u64) -> Result<i128, PledgeError> {
        let key = DataKey::Pledge(pledge_id);
        let mut pledge: Pledge = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(PledgeError::PledgeNotFound)?;

        if pledge.status != PledgeStatus::Active {
            return Err(PledgeError::PledgeNotActive);
        }
        if pledge.completed_checkins < pledge.required_checkins {
            return Err(PledgeError::GoalNotCompleted);
        }

        pledge.owner.require_auth();
        pledge.status = PledgeStatus::Completed;

        let client = token::Client::new(&env, &pledge.token);
        client.transfer(&env.current_contract_address(), &pledge.owner, &pledge.stake);

        env.storage().persistent().set(&key, &pledge);
        PledgeRefunded {
            pledge_id,
            amount: pledge.stake,
        }
        .publish(&env);
        Ok(pledge.stake)
    }

    /// Permissionless settlement after deadline if goal was not completed: sends stake to forfeit recipient.
    pub fn settle_forfeit(env: Env, pledge_id: u64) -> Result<i128, PledgeError> {
        let key = DataKey::Pledge(pledge_id);
        let mut pledge: Pledge = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(PledgeError::PledgeNotFound)?;

        if pledge.status != PledgeStatus::Active {
            return Err(PledgeError::PledgeNotActive);
        }
        if env.ledger().timestamp() <= pledge.deadline {
            return Err(PledgeError::DeadlineNotReached);
        }
        if pledge.completed_checkins >= pledge.required_checkins {
            // Goal was actually completed; refund owner instead of forfeiting
            pledge.status = PledgeStatus::Completed;
            let client = token::Client::new(&env, &pledge.token);
            client.transfer(&env.current_contract_address(), &pledge.owner, &pledge.stake);
            env.storage().persistent().set(&key, &pledge);
            PledgeRefunded {
                pledge_id,
                amount: pledge.stake,
            }
            .publish(&env);
            return Ok(pledge.stake);
        }

        pledge.status = PledgeStatus::Forfeited;
        let client = token::Client::new(&env, &pledge.token);
        client.transfer(
            &env.current_contract_address(),
            &pledge.forfeit_recipient,
            &pledge.stake,
        );

        env.storage().persistent().set(&key, &pledge);
        PledgeForfeited {
            pledge_id,
            amount: pledge.stake,
        }
        .publish(&env);
        Ok(pledge.stake)
    }

    /// Referee records a check-in accompanied by a SHA-256 hash of off-chain proof evidence.
    pub fn record_checkin_with_proof(
        env: Env,
        pledge_id: u64,
        proof_hash: BytesN<32>,
    ) -> Result<u32, PledgeError> {
        let key = DataKey::Pledge(pledge_id);
        let mut pledge: Pledge = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(PledgeError::PledgeNotFound)?;

        if pledge.status != PledgeStatus::Active {
            return Err(PledgeError::PledgeNotActive);
        }
        if env.ledger().timestamp() > pledge.deadline {
            return Err(PledgeError::DeadlinePassed);
        }

        pledge.referee.require_auth();
        pledge.completed_checkins = pledge.completed_checkins.saturating_add(1);
        pledge.last_proof_hash = Some(proof_hash);

        env.storage().persistent().set(&key, &pledge);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        ProofCheckinRecorded {
            pledge_id,
            completed_checkins: pledge.completed_checkins,
        }
        .publish(&env);
        Ok(pledge.completed_checkins)
    }

    /// Return all pledge IDs created by `owner`.
    pub fn list_owner_pledges(env: Env, owner: Address) -> Vec<u64> {
        env.storage()
            .persistent()
            .get(&DataKey::OwnerPledges(owner))
            .unwrap_or_else(|| Vec::new(&env))
    }

    /// Allow owner to extend (never shorten) an active pledge's deadline.
    pub fn extend_deadline(env: Env, pledge_id: u64, new_deadline: u64) -> Result<u64, PledgeError> {
        let key = DataKey::Pledge(pledge_id);
        let mut pledge: Pledge = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(PledgeError::PledgeNotFound)?;
        if pledge.status != PledgeStatus::Active {
            return Err(PledgeError::PledgeNotActive);
        }
        if new_deadline <= pledge.deadline {
            return Err(PledgeError::InvalidDeadline);
        }
        pledge.owner.require_auth();
        pledge.deadline = new_deadline;
        env.storage().persistent().set(&key, &pledge);
        env.storage()
            .persistent()
            .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        DeadlineExtended {
            pledge_id,
            new_deadline,
        }
        .publish(&env);
        Ok(new_deadline)
    }

    /// Allow owner to reassign the referee on an active pledge (cannot self-verify).
    pub fn update_referee(env: Env, pledge_id: u64, new_referee: Address) -> Result<(), PledgeError> {
        let key = DataKey::Pledge(pledge_id);
        let mut pledge: Pledge = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(PledgeError::PledgeNotFound)?;
        if pledge.status != PledgeStatus::Active {
            return Err(PledgeError::PledgeNotActive);
        }
        if new_referee == pledge.owner {
            return Err(PledgeError::RefereeCannotBeOwner);
        }
        pledge.owner.require_auth();
        pledge.referee = new_referee.clone();
        env.storage().persistent().set(&key, &pledge);
        RefereeUpdated {
            pledge_id,
            new_referee,
        }
        .publish(&env);
        Ok(())
    }

    /// Return remaining check-ins required to unlock full refund.
    pub fn remaining_checkins(env: Env, pledge_id: u64) -> Result<u32, PledgeError> {
        let pledge: Pledge = env
            .storage()
            .persistent()
            .get(&DataKey::Pledge(pledge_id))
            .ok_or(PledgeError::PledgeNotFound)?;
        Ok(pledge.required_checkins.saturating_sub(pledge.completed_checkins))
    }

    /// Return whether a pledge is currently eligible for permissionless forfeit settlement.
    pub fn is_forfeitable(env: Env, pledge_id: u64) -> Result<bool, PledgeError> {
        let pledge: Pledge = env
            .storage()
            .persistent()
            .get(&DataKey::Pledge(pledge_id))
            .ok_or(PledgeError::PledgeNotFound)?;
        Ok(pledge.status == PledgeStatus::Active
            && env.ledger().timestamp() > pledge.deadline
            && pledge.completed_checkins < pledge.required_checkins)
    }

    /// Allow owner to cancel and reclaim stake ONLY if zero check-ins have been recorded and deadline hasn't passed.
    pub fn cancel_unstarted_pledge(env: Env, pledge_id: u64) -> Result<i128, PledgeError> {
        let key = DataKey::Pledge(pledge_id);
        let mut pledge: Pledge = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(PledgeError::PledgeNotFound)?;

        if pledge.status != PledgeStatus::Active {
            return Err(PledgeError::PledgeNotActive);
        }
        if env.ledger().timestamp() > pledge.deadline {
            return Err(PledgeError::DeadlinePassed);
        }
        if pledge.completed_checkins > 0 {
            return Err(PledgeError::PledgeNotActive);
        }

        pledge.owner.require_auth();
        pledge.status = PledgeStatus::Completed;

        let client = token::Client::new(&env, &pledge.token);
        client.transfer(&env.current_contract_address(), &pledge.owner, &pledge.stake);
        env.storage().persistent().set(&key, &pledge);
        PledgeCanceled {
            pledge_id,
            amount: pledge.stake,
        }
        .publish(&env);
        Ok(pledge.stake)
    }

    /// Update the forfeit charity/friend recipient while the pledge is active and before deadline.
    pub fn update_forfeit_recipient(
        env: Env,
        pledge_id: u64,
        new_recipient: Address,
    ) -> Result<(), PledgeError> {
        let key = DataKey::Pledge(pledge_id);
        let mut pledge: Pledge = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(PledgeError::PledgeNotFound)?;
        if pledge.status != PledgeStatus::Active {
            return Err(PledgeError::PledgeNotActive);
        }
        if env.ledger().timestamp() > pledge.deadline {
            return Err(PledgeError::DeadlinePassed);
        }
        pledge.owner.require_auth();
        pledge.forfeit_recipient = new_recipient.clone();
        env.storage().persistent().set(&key, &pledge);
        ForfeitRecipientUpdated {
            pledge_id,
            new_recipient,
        }
        .publish(&env);
        Ok(())
    }

    /// Return whether a pledge is currently in the Active state.
    pub fn is_active(env: Env, pledge_id: u64) -> Result<bool, PledgeError> {
        let pledge: Pledge = env
            .storage()
            .persistent()
            .get(&DataKey::Pledge(pledge_id))
            .ok_or(PledgeError::PledgeNotFound)?;
        Ok(pledge.status == PledgeStatus::Active)
    }

    /// Return total number of pledges created by `owner`.
    pub fn owner_pledge_count(env: Env, owner: Address) -> u32 {
        Self::list_owner_pledges(env, owner).len()
    }
}
