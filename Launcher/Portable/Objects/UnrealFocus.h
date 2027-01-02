#pragma once
#include "Interaction.h"
#include "Engine/World.h"
#include "CollisionShape.h"
#include "CollisionQueryParams.h"

// Describe receives the first blocking hit and returns live host facts.
// An unlabelled wall is opaque. Only a clear ray permits the wider sweep.
namespace GrokObjects {
template<class DescribeHit>
Hit Focus(UWorld& world,const FVector& origin,const FVector& direction,
          const Policy& policy,const FCollisionQueryParams& params,
          DescribeHit describe,ECollisionChannel channel=ECC_Visibility) {
    if(!std::isfinite(policy.Reach) || policy.Reach<=0 || direction.IsNearlyZero()) return {};
    const auto end=origin+direction.GetSafeNormal()*(100.0*policy.Reach);
    FHitResult contact;
    if(!world.LineTraceSingleByChannel(contact,origin,end,channel,params)) {
        if(!std::isfinite(policy.Sweep) || policy.Sweep<=0 ||
           !world.SweepSingleByChannel(contact,origin,end,FQuat::Identity,channel,
                                     FCollisionShape::MakeSphere(100.f*policy.Sweep),params)) return {};
        FHitResult obstruction;
        if(world.LineTraceSingleByChannel(obstruction,origin,contact.ImpactPoint,channel,params)
           && obstruction.GetComponent()!=contact.GetComponent()) return {};
    }
    auto h=describe(contact);
    h.Distance=static_cast<float>(FVector::Distance(origin,contact.ImpactPoint)*.01);
    return h.Distance<=policy.Reach?h:Hit{};
}
}
