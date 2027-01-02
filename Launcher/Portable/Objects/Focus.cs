using System;
using UnityEngine;

namespace Grok.Objects
{
    public static class Focus
    {
        // Restrict the mask to world blockers and candidates, excluding the user.
        public static Hit Cast(Ray ray, Policy policy, int mask, Func<RaycastHit, Hit> describe)
        {
            if (!(policy.Reach>0) || float.IsInfinity(policy.Reach) || ray.direction.sqrMagnitude==0)
                return default;
            const QueryTriggerInteraction mode=QueryTriggerInteraction.Ignore;
            if (!Physics.Raycast(ray,out var contact,policy.Reach,mask,mode))
            {
                if (!(policy.Sweep>0) || float.IsInfinity(policy.Sweep) ||
                    !Physics.SphereCast(ray,policy.Sweep,out contact,policy.Reach,mask,mode))
                    return default;
                if (Physics.Linecast(ray.origin,contact.point,out var other,mask,mode)
                    && other.collider!=contact.collider) return default;
            }
            var hit=describe(contact);
            hit.Distance=Vector3.Distance(ray.origin,contact.point);
            return hit.Distance<=policy.Reach?hit:default;
        }
    }
}
