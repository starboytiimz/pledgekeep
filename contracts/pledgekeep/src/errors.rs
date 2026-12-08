use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum PledgeError {
    InvalidStake = 1,
    InvalidGoalTarget = 2,
    InvalidDeadline = 3,
    RefereeCannotBeOwner = 4,
    PledgeNotFound = 5,
    PledgeNotActive = 6,
    DeadlinePassed = 7,
    DeadlineNotReached = 8,
    GoalNotCompleted = 9,
    InvalidAsset = 10,
    InvalidTitle = 11,
    InvalidParty = 12,
    GoalAlreadyCompleted = 13,
    TermsLocked = 14,
    OwnerPledgeLimit = 15,
    RecipientCannotReceive = 16,
    UnsupportedNetwork = 17,
    InsufficientStorageLifetime = 18,
    UnexpectedCheckinSequence = 19,
    DuplicateProof = 20,
}
