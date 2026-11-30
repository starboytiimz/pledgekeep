use soroban_sdk::{contractevent, Address};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PledgeCreated {
    #[topic]
    pub pledge_id: u64,
    #[topic]
    pub owner: Address,
    pub stake: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CheckinRecorded {
    #[topic]
    pub pledge_id: u64,
    pub completed_checkins: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProofCheckinRecorded {
    #[topic]
    pub pledge_id: u64,
    pub completed_checkins: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PledgeRefunded {
    #[topic]
    pub pledge_id: u64,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PledgeForfeited {
    #[topic]
    pub pledge_id: u64,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DeadlineExtended {
    #[topic]
    pub pledge_id: u64,
    pub new_deadline: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RefereeUpdated {
    #[topic]
    pub pledge_id: u64,
    pub new_referee: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PledgeCanceled {
    #[topic]
    pub pledge_id: u64,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ForfeitRecipientUpdated {
    #[topic]
    pub pledge_id: u64,
    pub new_recipient: Address,
}
