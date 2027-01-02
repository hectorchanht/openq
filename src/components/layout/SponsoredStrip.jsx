import { Box, Text } from "@chakra-ui/react";
import { Button } from "@dawn-studio/components/react";
import React from "react";
import { track } from "../../libs/analytics";
import {
  SPONSORED_HIDE_EVENT,
  isSponsoredHidden,
  tipJar,
  visibleReferralLinks,
} from "../../libs/sponsored";

const pillStyle = {
  borderRadius: 999,
  flexShrink: 0, // never clip a button — scroll the row instead
  fontSize: "0.8125rem",
  whiteSpace: "nowrap",
};

// Slim sponsored strip: first content block under the header.
// - horizontally scrollable on narrow screens (hidden scrollbar)
// - tip jar first (Hector's own product: rel="noopener" only)
// - referral pills after (rel="noopener sponsored")
// - The old honor-system × is gone. The strip renders nothing ONLY while
//   localStorage dawn_sponsored_hidden === "1" (the explicit toggle in
//   Settings); being a supporter (dawn_supporter) does NOT hide the strip.
//   It stays in sync same-tab via SPONSORED_HIDE_EVENT and cross-tab via
//   the native "storage" event.
// Hydration-safe: localStorage is read inside useEffect; the strip renders
// identically on server and first client render, then hides on mount if
// the flag is set.
const SponsoredStrip = () => {
  const [hidden, setHidden] = React.useState(false);

  React.useEffect(() => {
    const sync = () => setHidden(isSponsoredHidden());
    sync();
    window.addEventListener(SPONSORED_HIDE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(SPONSORED_HIDE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const jar = tipJar();
  const referrals = visibleReferralLinks();
  if (hidden || (!jar.url && referrals.length === 0)) return null;

  return (
    <Box
      display="flex"
      alignItems="center"
      gap={2}
      py={1.5}
      overflowX="auto"
      css={{
        scrollbarWidth: "none",
        "&::-webkit-scrollbar": { display: "none" },
      }}
      aria-label="Sponsored links"
    >
      <Text
        fontSize="10px"
        textTransform="uppercase"
        letterSpacing="wider"
        opacity={0.45}
        flexShrink={0}
      >
        Sponsored
      </Text>

      {jar.url && (
        <Button
          href={jar.url}
          target="_blank"
          rel="noopener"
          onClick={() => track('tip_jar_opened', { location: 'sponsored_strip' })}
          size="sm"
          style={{ ...pillStyle, backgroundColor: jar.bg, color: jar.color }}
        >
          {jar.label}
        </Button>
      )}

      {referrals.map(({ id, label, url, bg, color }) => (
        <Button
          key={id}
          href={url}
          target="_blank"
          rel="noopener sponsored"
          size="sm"
          style={{ ...pillStyle, backgroundColor: bg, color }}
        >
          {label}
        </Button>
      ))}
    </Box>
  );
};

export default SponsoredStrip;
