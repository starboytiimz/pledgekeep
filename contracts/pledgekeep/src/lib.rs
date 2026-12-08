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
use soroban_sdk::{contract, contractimpl, token, Address, Bytes, BytesN, Env, String, Vec};
use types::{DataKey, Pledge, PledgeStatus};

const TESTNET_PASSPHRASE: &[u8] = b"Test SDF Network ; September 2015";
const TESTNET_USDC_ISSUER: &str = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const TESTNET_USDC: &str = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const MAX_DURATION: u64 = 7 * 86_400;
const MAX_CHECKINS: u32 = 100;
const MAX_TITLE_BYTES: usize = 120;
const MAX_OWNER_PLEDGES: u32 = 256;
// Ledger close times increase by at least one whole second per ledger.
const SETTLEMENT_GRACE: u64 = 86_400;
const TTL_THRESHOLD: u32 = (MAX_DURATION + SETTLEMENT_GRACE) as u32;
const TTL_EXTEND_TO: u32 = TTL_THRESHOLD + 86_400;

#[contract]
pub struct PledgeKeepContract;

#[contractimpl]
impl PledgeKeepContract {
    pub fn __constructor(env: Env, asset: Address) -> Result<(), PledgeError> {
        let testnet_id = env
            .crypto()
            .sha256(&Bytes::from_slice(&env, TESTNET_PASSPHRASE));
        let network = env.ledger().network_id();
        // The zero network ID belongs to the isolated SDK test host.
        if network != testnet_id.to_bytes() && network != BytesN::from_array(&env, &[0; 32]) {
            return Err(PledgeError::UnsupportedNetwork);
        }
        if network == testnet_id.to_bytes()
            && asset != Address::from_string(&String::from_str(&env, TESTNET_USDC))
        {
            return Err(PledgeError::InvalidAsset);
        }
        if token::StellarAssetClient::new(&env, &asset).try_decimals() != Ok(Ok(7)) {
            return Err(PledgeError::InvalidAsset);
        }
        env.storage().instance().set(&DataKey::Asset, &asset);
        touch_instance(&env);
        Ok(())
    }

    pub fn settings(env: Env) -> (Address, u64, u64) {
        (asset(&env), env.ledger().timestamp(), MAX_DURATION)
    }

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
        let now = env.ledger().timestamp();
        if stake <= 0 || stake > i128::from(i64::MAX) {
            return Err(PledgeError::InvalidStake);
        }
        if !(1..=MAX_CHECKINS).contains(&required_checkins) {
            return Err(PledgeError::InvalidGoalTarget);
        }
        if deadline <= now || deadline - now > MAX_DURATION {
            return Err(PledgeError::InvalidDeadline);
        }
        require_deadline_coverage(&env, deadline)?;
        if owner == Address::from_string(&String::from_str(&env, TESTNET_USDC_ISSUER)) {
            return Err(PledgeError::InvalidParty);
        }
        validate_parties(&env, &owner, &referee, &forfeit_recipient)?;
        if token != asset(&env) {
            return Err(PledgeError::InvalidAsset);
        }
        let title_len = title.len() as usize;
        if title_len == 0 || title_len > MAX_TITLE_BYTES {
            return Err(PledgeError::InvalidTitle);
        }
        let mut title_bytes = [0; MAX_TITLE_BYTES];
        title.copy_into_slice(&mut title_bytes[..title_len]);
        let title_text = core::str::from_utf8(&title_bytes[..title_len])
            .map_err(|_| PledgeError::InvalidTitle)?;
        if title_text.trim().is_empty() {
            return Err(PledgeError::InvalidTitle);
        }

        owner.require_auth();
        require_recipient(&env, &token, &forfeit_recipient)?;
        let owner_key = DataKey::OwnerPledges(owner.clone());
        let persistent = env.storage().persistent();
        let mut ids: Vec<u64> = persistent.get(&owner_key).unwrap_or_else(|| Vec::new(&env));
        if ids.len() >= MAX_OWNER_PLEDGES {
            return Err(PledgeError::OwnerPledgeLimit);
        }
        let instance = env.storage().instance();
        let id: u64 = instance.get(&DataKey::NextId).unwrap_or(1);
        let next = id.checked_add(1).ok_or(PledgeError::OwnerPledgeLimit)?;

        token::Client::new(&env, &token).transfer(&owner, env.current_contract_address(), &stake);

        instance.set(&DataKey::NextId, &next);
        ids.push_back(id);
        persistent.set(&owner_key, &ids);
        save(
            &env,
            &Pledge {
                id,
                owner: owner.clone(),
                referee,
                forfeit_recipient,
                token,
                stake,
                title,
                required_checkins,
                completed_checkins: 0,
                created_at: now,
                deadline,
                status: PledgeStatus::Active,
                last_proof_hash: None,
                proof_hashes: Vec::new(&env),
            },
        );
        PledgeCreated {
            pledge_id: id,
            owner,
            stake,
        }
        .publish(&env);
        Ok(id)
    }

    pub fn record_checkin(env: Env, pledge_id: u64, sequence: u32) -> Result<u32, PledgeError> {
        checkin(&env, pledge_id, sequence, None)
    }

    pub fn record_checkin_with_proof(
        env: Env,
        pledge_id: u64,
        sequence: u32,
        proof_hash: BytesN<32>,
    ) -> Result<u32, PledgeError> {
        checkin(&env, pledge_id, sequence, Some(proof_hash))
    }

    pub fn get_pledge(env: Env, pledge_id: u64) -> Result<Pledge, PledgeError> {
        load(&env, pledge_id)
    }

    pub fn get_pledge_view(env: Env, pledge_id: u64) -> Result<(Pledge, u64), PledgeError> {
        Ok((load(&env, pledge_id)?, env.ledger().timestamp()))
    }

    pub fn total_pledges(env: Env) -> u64 {
        let next: u64 = env.storage().instance().get(&DataKey::NextId).unwrap_or(1);
        next - 1
    }

    pub fn claim_refund(env: Env, pledge_id: u64) -> Result<i128, PledgeError> {
        let mut pledge = active_pledge(&env, pledge_id)?;
        if pledge.completed_checkins < pledge.required_checkins {
            return Err(PledgeError::GoalNotCompleted);
        }
        pledge.owner.require_auth();
        pledge.status = PledgeStatus::Completed;
        pay(&env, &pledge, &pledge.owner);
        PledgeRefunded {
            pledge_id,
            amount: pledge.stake,
        }
        .publish(&env);
        Ok(pledge.stake)
    }

    pub fn settle_forfeit(env: Env, pledge_id: u64) -> Result<i128, PledgeError> {
        let mut pledge = active_pledge(&env, pledge_id)?;
        if env.ledger().timestamp() <= pledge.deadline {
            return Err(PledgeError::DeadlineNotReached);
        }
        if pledge.completed_checkins >= pledge.required_checkins {
            return Err(PledgeError::GoalAlreadyCompleted);
        }
        pledge.status = PledgeStatus::Forfeited;
        pay(&env, &pledge, &pledge.forfeit_recipient);
        PledgeForfeited {
            pledge_id,
            amount: pledge.stake,
        }
        .publish(&env);
        Ok(pledge.stake)
    }

    pub fn list_owner_pledges(env: Env, owner: Address) -> Vec<u64> {
        env.storage()
            .persistent()
            .get(&DataKey::OwnerPledges(owner))
            .unwrap_or_else(|| Vec::new(&env))
    }

    pub fn extend_deadline(
        env: Env,
        pledge_id: u64,
        new_deadline: u64,
    ) -> Result<u64, PledgeError> {
        let mut pledge = amendable_pledge(&env, pledge_id)?;
        if new_deadline <= pledge.deadline || new_deadline - pledge.created_at > MAX_DURATION {
            return Err(PledgeError::InvalidDeadline);
        }
        require_deadline_coverage(&env, new_deadline)?;
        require_term_consent(&pledge);
        pledge.deadline = new_deadline;
        save(&env, &pledge);
        DeadlineExtended {
            pledge_id,
            new_deadline,
        }
        .publish(&env);
        Ok(new_deadline)
    }

    pub fn update_referee(
        env: Env,
        pledge_id: u64,
        new_referee: Address,
    ) -> Result<(), PledgeError> {
        let mut pledge = amendable_pledge(&env, pledge_id)?;
        validate_parties(&env, &pledge.owner, &new_referee, &pledge.forfeit_recipient)?;
        require_term_consent(&pledge);
        pledge.referee = new_referee.clone();
        save(&env, &pledge);
        RefereeUpdated {
            pledge_id,
            new_referee,
        }
        .publish(&env);
        Ok(())
    }

    pub fn remaining_checkins(env: Env, pledge_id: u64) -> Result<u32, PledgeError> {
        let pledge = load(&env, pledge_id)?;
        Ok(pledge.required_checkins - pledge.completed_checkins)
    }

    pub fn is_forfeitable(env: Env, pledge_id: u64) -> Result<bool, PledgeError> {
        let pledge = load(&env, pledge_id)?;
        Ok(pledge.status == PledgeStatus::Active
            && env.ledger().timestamp() > pledge.deadline
            && pledge.completed_checkins < pledge.required_checkins)
    }

    pub fn cancel_unstarted_pledge(env: Env, pledge_id: u64) -> Result<i128, PledgeError> {
        let mut pledge = amendable_pledge(&env, pledge_id)?;
        require_term_consent(&pledge);
        pledge.status = PledgeStatus::Canceled;
        pay(&env, &pledge, &pledge.owner);
        PledgeCanceled {
            pledge_id,
            amount: pledge.stake,
        }
        .publish(&env);
        Ok(pledge.stake)
    }

    pub fn update_forfeit_recipient(
        env: Env,
        pledge_id: u64,
        new_recipient: Address,
    ) -> Result<(), PledgeError> {
        let mut pledge = amendable_pledge(&env, pledge_id)?;
        validate_parties(&env, &pledge.owner, &pledge.referee, &new_recipient)?;
        require_term_consent(&pledge);
        require_recipient(&env, &pledge.token, &new_recipient)?;
        pledge.forfeit_recipient = new_recipient.clone();
        save(&env, &pledge);
        ForfeitRecipientUpdated {
            pledge_id,
            new_recipient,
        }
        .publish(&env);
        Ok(())
    }

    pub fn is_active(env: Env, pledge_id: u64) -> Result<bool, PledgeError> {
        Ok(load(&env, pledge_id)?.status == PledgeStatus::Active)
    }

    pub fn owner_pledge_count(env: Env, owner: Address) -> u32 {
        Self::list_owner_pledges(env, owner).len()
    }

    /// Anyone can pay to renew a pledge, its owner index, and this contract's instance and code.
    pub fn maintain_pledge(env: Env, pledge_id: u64) -> Result<(), PledgeError> {
        let pledge = load(&env, pledge_id)?;
        touch_pledge(&env, &pledge);
        Ok(())
    }
}

fn asset(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Asset).unwrap()
}

fn validate_parties(
    env: &Env,
    owner: &Address,
    referee: &Address,
    recipient: &Address,
) -> Result<(), PledgeError> {
    if owner == referee {
        return Err(PledgeError::RefereeCannotBeOwner);
    }
    let custody = env.current_contract_address();
    if owner == recipient
        || referee == recipient
        || owner == &custody
        || referee == &custody
        || recipient == &custody
    {
        return Err(PledgeError::InvalidParty);
    }
    Ok(())
}

fn require_recipient(env: &Env, token: &Address, recipient: &Address) -> Result<(), PledgeError> {
    // Transfers to the classic issuer burn the asset instead of crediting a recipient balance.
    if recipient == &Address::from_string(&String::from_str(env, TESTNET_USDC_ISSUER))
        || token::StellarAssetClient::new(env, token).try_authorized(recipient) != Ok(Ok(true))
    {
        return Err(PledgeError::RecipientCannotReceive);
    }
    Ok(())
}

fn load(env: &Env, id: u64) -> Result<Pledge, PledgeError> {
    env.storage()
        .persistent()
        .get(&DataKey::Pledge(id))
        .ok_or(PledgeError::PledgeNotFound)
}

fn active_pledge(env: &Env, id: u64) -> Result<Pledge, PledgeError> {
    let pledge = load(env, id)?;
    if pledge.status != PledgeStatus::Active {
        return Err(PledgeError::PledgeNotActive);
    }
    Ok(pledge)
}

fn amendable_pledge(env: &Env, id: u64) -> Result<Pledge, PledgeError> {
    let pledge = active_pledge(env, id)?;
    if env.ledger().timestamp() > pledge.deadline {
        return Err(PledgeError::DeadlinePassed);
    }
    if pledge.completed_checkins != 0 {
        return Err(PledgeError::TermsLocked);
    }
    Ok(pledge)
}

fn require_term_consent(pledge: &Pledge) {
    pledge.owner.require_auth();
    pledge.referee.require_auth();
    pledge.forfeit_recipient.require_auth();
}

fn require_deadline_coverage(env: &Env, deadline: u64) -> Result<(), PledgeError> {
    let needed = deadline - env.ledger().timestamp() + SETTLEMENT_GRACE;
    if needed > u64::from(env.storage().max_ttl()) {
        return Err(PledgeError::InsufficientStorageLifetime);
    }
    Ok(())
}

fn touch_instance(env: &Env) {
    let target = TTL_EXTEND_TO.min(env.storage().max_ttl());
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD.min(target), target);
}

fn touch_pledge(env: &Env, pledge: &Pledge) {
    let target = TTL_EXTEND_TO.min(env.storage().max_ttl());
    let threshold = TTL_THRESHOLD.min(target);
    let storage = env.storage().persistent();
    storage.extend_ttl(&DataKey::Pledge(pledge.id), threshold, target);
    storage.extend_ttl(
        &DataKey::OwnerPledges(pledge.owner.clone()),
        threshold,
        target,
    );
    touch_instance(env);
}

fn save(env: &Env, pledge: &Pledge) {
    env.storage()
        .persistent()
        .set(&DataKey::Pledge(pledge.id), pledge);
    touch_pledge(env, pledge);
}

fn pay(env: &Env, pledge: &Pledge, recipient: &Address) {
    // A failed transfer rolls the pledge write and its TTL updates back with the invocation.
    save(env, pledge);
    token::Client::new(env, &pledge.token).transfer(
        &env.current_contract_address(),
        recipient,
        &pledge.stake,
    );
}

fn checkin(
    env: &Env,
    pledge_id: u64,
    sequence: u32,
    proof: Option<BytesN<32>>,
) -> Result<u32, PledgeError> {
    let mut pledge = active_pledge(env, pledge_id)?;
    let timestamp = env.ledger().timestamp();
    if timestamp > pledge.deadline {
        return Err(PledgeError::DeadlinePassed);
    }
    if pledge.completed_checkins >= pledge.required_checkins {
        return Err(PledgeError::GoalAlreadyCompleted);
    }
    pledge.referee.require_auth();
    if sequence != pledge.completed_checkins + 1 {
        return Err(PledgeError::UnexpectedCheckinSequence);
    }
    if let Some(hash) = &proof {
        if pledge.proof_hashes.contains(hash) {
            return Err(PledgeError::DuplicateProof);
        }
        pledge.proof_hashes.push_back(hash.clone());
        pledge.last_proof_hash = Some(hash.clone());
    }
    pledge.completed_checkins = sequence;
    save(env, &pledge);

    let completed_checkins = pledge.completed_checkins;
    if let Some(proof_hash) = proof {
        ProofCheckinRecorded {
            pledge_id,
            completed_checkins,
            referee: pledge.referee,
            timestamp,
            proof_hash,
        }
        .publish(env);
    } else {
        CheckinRecorded {
            pledge_id,
            completed_checkins,
            referee: pledge.referee,
            timestamp,
        }
        .publish(env);
    }
    Ok(completed_checkins)
}
