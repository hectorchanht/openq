import { ArrowRightIcon, CloseIcon, MoonIcon, SunIcon } from "@chakra-ui/icons";
import { Box, HStack, Input, Text, VStack, useColorMode } from "@chakra-ui/react";
import { Button } from "@dawn-studio/components/react";
import { useAtom } from "jotai";
import { motion } from "framer-motion";
import { useRouter } from 'next/router';
import React from "react";
import { useFocus, useRelayOfflineConfirmed, useScrollCollapsed } from "../../libs/hooks";
import { alertMsgAtom, aliasAtom, threadIdAtom } from "../../libs/jotaiAtoms";
import { isReservedSegment, nameToSegment, roomPath } from "../../libs/url";
import AppDialog from "../AppDialog";
import Logo, { LogoMark } from "../Logo";
import SignInPanel from "../SignInPanel";
import ThoughtHeapButton from "../ThoughtHeap";

// Relay status: silent when healthy — the green dot was always on, pure
// noise. Only speaks up on CONFIRMED failure (offline for 5s+): a pulsing
// red "Offline" pill. (Still checking / healthy → render nothing.)
const RelayStatus = () => {
  const offline = useRelayOfflineConfirmed();
  if (!offline) return null;
  return (
    <Box
      display="flex" alignItems="center" gap={1.5} px={2.5} py={1}
      borderRadius="full" bg="red.500" color="white"
      fontSize="xs" fontWeight="bold" flexShrink={0}
      title="Couldn't reach the relay — your posts stay on this device only"
      aria-label="relay connection failed"
    >
      <motion.span
        style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: "#fff" }}
        animate={{ opacity: [1, 0.25, 1] }}
        transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
      />
      Offline
    </Box>
  );
};

const Header = () => {
  const router = useRouter();
  const [alias] = useAtom(aliasAtom);
  const [alertMsg, setAlertMsg] = useAtom(alertMsgAtom);
  const [thread] = useAtom(threadIdAtom);

  const { toggleColorMode, colorMode } = useColorMode();
  // Landing header scroll-collapse: past ~120px the full header gives the
  // screen back to the content and shrinks to the slim one-row bar.
  const scrolled = useScrollCollapsed(120, 40);
  const [username, setUsernameState] = React.useState('');
  const [roomError, setRoomError] = React.useState('');
  const [usernameRef, setInputUsernameFocus] = useFocus()

  React.useEffect(() => {
    setInputUsernameFocus();
  }, [setInputUsernameFocus]);

  // Location is owned by the URL (see UrlSync in _app.js): entering and
  // leaving rooms/pages is navigation, never a bare atom write.
  const exitThread = React.useCallback(() => {
    setUsernameState('');
    setRoomError('');
    if (router.asPath.split(/[?#]/)[0] !== '/') router.push('/');
  }, [router]);

  const enterRoom = React.useCallback(() => {
    const segment = nameToSegment(username);
    if (!segment) return;
    if (isReservedSegment(segment)) {
      setRoomError(`“${segment}” is a reserved name — pick a different queue name.`);
      return;
    }
    setRoomError('');
    router.push(roomPath(segment));
  }, [username, router]);

  React.useEffect(() => {
    function handleKeyDown(e) {
      // Escape in an open dialog closes the dialog, not the queue
      if (e.key === 'Escape' && (thread || alias) && !document.querySelector('dialog[open]')) {
        exitThread()
      }
    }
    document.addEventListener('keydown', handleKeyDown);

    // Don't forget to clean up
    return function cleanup() {
      document.removeEventListener('keydown', handleKeyDown);
    }
  }, [exitThread, thread, alias]);

  const setUsername = (e) => { setUsernameState(e.target.value); if (roomError) setRoomError(''); };

  const toggleColor = (
    <Button
      iconOnly
      variant="ghost"
      size="sm"
      aria-label="toggle ColorMode"
      onClick={toggleColorMode}
      style={{ color: colorMode === "light" ? 'var(--dc-info)' : 'var(--dc-warning)' }}
    >
      {colorMode === "light" ? <MoonIcon /> : <SunIcon />}
    </Button>
  );

  const handleEnterShortSecret = (event) => {
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) enterRoom();
  };

  // Joined input group: room-name input with the » button attached at its
  // right end (search-bar style). The button's -1px overlap + square inner
  // corners make them read as one control; it can never wrap onto its own
  // row, which was the mobile shrink-to-fit trigger.
  const roomEntry = (
    <VStack w="100%" spacing={1.5} align="stretch">
      <HStack spacing={0} w="100%">
        <Input
          ref={usernameRef}
          value={username}
          placeholder="Queue name — e.g. town-hall"
          onChange={setUsername}
          onKeyDown={handleEnterShortSecret}
          size="lg"
          flex={1}
          minW={0}
          borderRightRadius={0}
          position="relative"
          _focus={{ zIndex: 1 }}
        />
        <Button
          iconOnly
          variant="primary"
          size="lg"
          aria-label="join the queue"
          title="Join the queue — no signup needed"
          disabled={!username.length || !!alertMsg.length}
          onClick={enterRoom}
          borderLeftRadius={0}
          style={{ flexShrink: 0, marginLeft: -1, borderRadius: '0 var(--dc-radius) var(--dc-radius) 0' }}
        >
          <ArrowRightIcon />
        </Button>
      </HStack>
      {roomError && (
        <Text fontSize="xs" color="red.300" px={1} lineHeight="1.5" role="alert">
          {roomError}
        </Text>
      )}
      <Text fontSize="xs" opacity={0.6} px={1} lineHeight="1.5">
        💡 Type a queue name and hit <b>→</b> to join the discussion. No signup, no app.
      </Text>
    </VStack>
  );

  // Quick sign-in: the slim bars have no room for the inline SignInPanel,
  // so they carry a 🔑 button opening the SAME panel in a modal (no fork).
  // Signed in, the modal shows account state / my pages / sign-out.
  const [signInOpen, setSignInOpen] = React.useState(false);
  React.useEffect(() => { setSignInOpen(false); }, [router.asPath]);
  const signInButton = (
    <Button
      iconOnly
      variant="ghost"
      size="sm"
      aria-label="Sign in / your account"
      title="Sign in / your account"
      onClick={() => setSignInOpen(true)}
      style={{ flexShrink: 0 }}
    >
      <Text fontSize="lg">🔑</Text>
    </Button>
  );
  const signInModal = (
    <AppDialog isOpen={signInOpen} onClose={() => setSignInOpen(false)} title="🔑 Your account">
      <SignInPanel bare />
    </AppDialog>
  );

  // On your private page (alias set by the sign-in panel) the header
  // collapses exactly like it does inside a queue.
  const onOwnPage = !!alias;

  // In a room (or on your private page) the header collapses to ONE slim
  // row of controls only. The room name no longer lives up here — it gets
  // its own hero section below (RoomHeader), so it never competes with the
  // header buttons for space on narrow screens.
  const compactBar = (
    <HStack spacing={1} w="100%" alignItems="center" justifyContent="space-between">
      <Box onClick={exitThread} cursor="pointer" flexShrink={0} lineHeight={0}
        aria-label="back to home" title={thread ? `Back to home (queue: ${thread})` : "Back to home"}>
        <LogoMark size={26} />
      </Box>
      <HStack spacing={0} alignItems="center">
        <ThoughtHeapButton />
        <RelayStatus />
        {signInButton}
        {toggleColor}
        <Button
          iconOnly
          variant="ghost"
          size="sm"
          onClick={exitThread}
          aria-label={onOwnPage ? "leave page" : "exit queue"}
          style={{ flexShrink: 0, color: 'var(--dc-error)' }}
        >
          <CloseIcon />
        </Button>
      </HStack>
    </HStack>
  );

  // Landing, scrolled down: the SAME slim one-row bar as in a room, minus
  // the close button (there is nothing to exit) — logo mark, heap, relay
  // status, theme toggle. Tapping the mark is home (a safe no-op here).
  const landingCompactBar = (
    <HStack spacing={1} w="100%" alignItems="center" justifyContent="space-between">
      <Box onClick={exitThread} cursor="pointer" flexShrink={0} lineHeight={0}
        aria-label="back to home" title="Back to home">
        <LogoMark size={26} />
      </Box>
      <HStack spacing={0} alignItems="center">
        <ThoughtHeapButton />
        <RelayStatus />
        {signInButton}
        {toggleColor}
      </HStack>
    </HStack>
  );

  const slim = !!(onOwnPage || thread);
  const showCompact = slim || scrolled;

  return (
    <Box as={"header"} mb={3} position="sticky" top={2} zIndex={20}>
      <VStack
        layerStyle="glass"
        borderRadius="2xl"
        p={2}
        spacing={2}
        align="stretch"
      >
        {/* Swap is keyed + faded so the height change reads as a ~200ms
            settle, not a snap (framer-motion, already a dependency). */}
        <motion.div
          key={showCompact ? "compact" : "full"}
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
        >
          {showCompact ? (slim ? compactBar : landingCompactBar) : (
            <VStack spacing={2} align="stretch" w="100%">
              {/* Row 1: brand lockup left, status controls right */}
              <HStack justifyContent="space-between" alignItems="center" w="100%" spacing={2}>
                <Logo size={30} wordmark onClick={exitThread} />
                <HStack spacing={0} flexShrink={0}>
                  <ThoughtHeapButton />
                  <RelayStatus />
                  {toggleColor}
                </HStack>
              </HStack>
              {/* Row 2: room entry */}
              {roomEntry}
              {/* Row 3: email sign-in + private page ownership */}
              <SignInPanel />
            </VStack>
          )}
        </motion.div>
      </VStack>
      {signInModal}
    </Box>
  );
};

export default Header;
