import type { IntegrationProviderId } from "@/lib/integrations/types";
import { getIntegrationCatalogItem } from "@/lib/integrations/catalog";

export function getIntegrationIconUrl(provider: IntegrationProviderId) {
  const item = getIntegrationCatalogItem(provider);
  return item?.iconUrl ?? "";
}
