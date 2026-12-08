use soroban_sdk::{contracttype, Address, BytesN, String, Vec};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    NextId,
    Asset,
    Pledge(u64),
    OwnerPledges(Address),
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum PledgeStatus {
    Active = 0,
    Completed = 1,
    Forfeited = 2,
    Canceled = 3,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Pledge {
    pub id: u64,
    pub owner: Address,
    pub referee: Address,
    pub forfeit_recipient: Address,
    pub token: Address,
    pub stake: i128,
    pub title: String,
    pub required_checkins: u32,
    pub completed_checkins: u32,
    pub created_at: u64,
    pub deadline: u64,
    pub status: PledgeStatus,
    pub last_proof_hash: Option<BytesN<32>>,
    pub proof_hashes: Vec<BytesN<32>>,
}
