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
}
