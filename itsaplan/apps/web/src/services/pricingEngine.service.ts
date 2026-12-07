import { useQuery } from '@tanstack/react-query';
import { getPricingAccess } from '@/lib/api/endpoints/pricingEngine';

const KEY = ['pricing-engine'] as const;

// Whether the Pricing engine buttons show in a workspace. The server decides
// (owners, HR, the admin, or a role with the Pricing engine permission).
export function usePricingAccessQuery(projectKey: string | null | undefined) {
  return useQuery({
    queryKey: [...KEY, 'access', projectKey],
    queryFn: () => getPricingAccess(projectKey!),
    enabled: !!projectKey,
    staleTime: 60_000,
  });
}
