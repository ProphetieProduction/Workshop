#pragma once

namespace Social
{
// Copy per world, region or call. No process-wide defaults to mutate.
// Durations use the caller's calendar units. Explicit shift times override policy.
struct Rules
{
    // Planning
    int RestBase = 1;
    int LowCash = 2;
    int UrgentIncome = 10;
    int NormalIncome = 2;
    int VisitCash = 1;
    int VisitSafety = 1;
    int VisitSolidarity = 1;

    // Conversation
    int AdmitTrust = 2;
    int AdmitRespect = 1;
    int ExposureTrust = -5;
    int ExposureRespect = -2;
    int ExposureNotoriety = 2;
    int BluffTrust = 0;
    int BluffFavour = 1;
    int RumourBarrier = 3;
    int PersuasionBarrier = 1;
    int VouchTrust = 1;
    int VouchFavour = 1;

    // Counters
    int DiversionBias = 2;
    int MissLimit = 2;

    // Crew
    int EstrangedAfter = 12;
    int RivalAfter = 2;
    int EstrangedPrice = 40;
    int RivalPrice = 20;
    int ShareInterval = 3;
    int ShareTrust = 1;

    // Household
    int RefusalAge = 2;
    int DiscountMonths = 12;
    int Discount = 1;

    // Labour
    int ReferralBonus = 3;
    int Qualification = 2;
    int CoverMinimum = 2;

    // Neighbours
    int InviteInterval = 12;
    int SplitAfter = 4;
    int StrainAfter = 2;
    int StayAfter = 2;

    // Schedule
    int Closing = 330;
    int BreakLength = 75;
    int ShoppingTime = 30;
    int FatigueLimit = 6;
    int ShoppingCash = 1;
    int ScarcityFactor = 3;
    int ScarcityMarkup = 2;
    int DiscountTrust = 4;
    int TrustDiscount = 1;
    int MinimumPrice = 1;

    // Memory
    int BondScale = 1;
    int ServiceScale = 1;
};
}
