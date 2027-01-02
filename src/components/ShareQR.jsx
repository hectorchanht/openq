import { Box, Text, useDisclosure, VStack } from "@chakra-ui/react";
import { Button } from "@dawn-studio/components/react";
import { QRCodeSVG } from "qrcode.react";
import React from "react";
import { track } from "../libs/analytics";
import { roomUrl } from "../libs/url";
import AppDialog from "./AppDialog";

// Scan-to-join: shows a large QR code of the thread URL so an audience can
// join instantly from their phones. Meant to be screen-shared at events.
const ShareQR = ({ thread }) => {
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [url, setUrl] = React.useState("");
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    setUrl(roomUrl(window.location.origin, thread));
  }, [thread]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      /* clipboard unavailable — the URL is visible to type manually */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (!thread) return null;

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => { track('share_clicked', { source: 'qr_join' }); onOpen(); }}
        title="Show a QR code so the audience can join from their phones"
      >
        <Box as="span" mr={1}>▦</Box> QR join
      </Button>

      <AppDialog isOpen={isOpen} onClose={onClose} title={`Scan to join “${thread}”`}>
        <VStack spacing={3}>
          <Box bg="white" p={4} borderRadius="md">
            {url && <QRCodeSVG value={url} size={240} level="M" />}
          </Box>
          <Text fontSize="sm" opacity={0.75} wordBreak="break-all" textAlign="center">
            {url}
          </Text>
          <Button variant="outline" size="sm" onClick={copy}>
            {copied ? "Copied!" : "Copy link"}
          </Button>
        </VStack>
      </AppDialog>
    </>
  );
};

export default ShareQR;
