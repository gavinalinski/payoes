import Script from "next/script";
import { readPublicEnvFromProcess } from "@/lib/runtime/public-env";

export function RuntimePublicEnv() {
  const publicEnv = readPublicEnvFromProcess();

  return (
    <Script
      id="payoes-public-env"
      strategy="beforeInteractive"
      dangerouslySetInnerHTML={{
        __html: `window.__PAYOES_PUBLIC_ENV__=${JSON.stringify(publicEnv)}`,
      }}
    />
  );
}
