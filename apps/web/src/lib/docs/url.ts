import { getPublicEnv } from "@/lib/runtime/public-env";

export function getDocsUrl() {
  return getPublicEnv().docsUrl;
}

export function getDocsQuickstartUrl() {
  return `${getDocsUrl()}/quickstart`;
}
