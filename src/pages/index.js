import { Box, Button, Heading, HStack, SimpleGrid, Text, VStack } from "@chakra-ui/react";
import { motion } from "framer-motion";
import { useAtom } from "jotai";
import { useRouter } from 'next/router';
import React from 'react';
import AddPost from '../components/AddPost';
import Layout from '../components/layout/Layout';
import Logo from '../components/Logo';
import PollsSection from '../components/PollsSection';
import PostList from '../components/PostList';
import PresentView from '../components/PresentView';
import RoomHeader from '../components/RoomHeader';
import Spotlight from '../components/Spotlight';
import ThreadMeta from '../components/ThreadMeta';
import { authorFilterAtom, myOnlyAtom, searchAtom, sortModeAtom, statusFilterAtom, threadIdAtom } from "../libs/jotaiAtoms";
import { buildViewQuery, parseLocation, parseViewQuery } from "../libs/url";

const Hero = () => (
  <Box textAlign="center" py={{ base: 8, md: 14 }} px={0}>
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      {/* fluid wordmark: clamp() scales with the viewport so "OpenQ"
          never clips on narrow phones (was cut off at 360px with nowrap). */}
      <Box display="flex" justifyContent="center" mb={4} maxW="100%">
        <Logo size={64} wordmark wordmarkFontSize="clamp(1.75rem, 9vw, 2.75rem)" />
      </Box>
      <Heading
        as="h1"
        size="2xl"
        mb={3}
        bgGradient="linear(to-r, #a78bfa, #e879f9)"
        bgClip="text"
      >
        A forum in a queue
      </Heading>
      <Text fontSize="lg" opacity={0.8} mb={6} maxW="560px" mx="auto">
        Anyone can open a queue — for an event, a team, or just one burning
        question. Everyone joins from their phones: ask, discuss, upvote the
        best to the front. No signup, no app.
      </Text>
      <Button
        size="lg"
        colorScheme="purple"
        onClick={() => {
          const input = document.querySelector('header input');
          if (input) input.focus();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        boxShadow="0 8px 30px rgba(139,92,246,0.4)"
        mb={10}
        /* wrap-friendly: long label must never force horizontal overflow */
        whiteSpace="normal"
        textAlign="center"
        maxW="100%"
        h="auto"
        py={4}
      >
        🚀 Open the Q — it takes 10 seconds
      </Button>
    </motion.div>

    <SimpleGrid columns={{ base: 1, md: 3 }} spacing={4} maxW="760px" mx="auto" textAlign="left">
      {[
        { emoji: '🔗', title: '1. Open the Q', body: 'Name a queue and flash the QR code. The audience joins instantly from their phones — no signup, no app to install.' },
        { emoji: '📋', title: '2. Questions queue up', body: 'They arrive live and the crowd upvotes the best to the front of the line. Duplicates get flagged, spam gets slow mode.' },
        { emoji: '🎙', title: '3. Work the queue', body: 'Spotlight questions on the big screen, mark them answered as you go, export the results when you\u2019re done.' },
      ].map((s, i) => (
        <motion.div
          key={s.title}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.15 + i * 0.12 }}
        >
          <Box layerStyle="glass" p={5} h="100%">
            <Text fontSize="2xl" mb={2}>{s.emoji}</Text>
            <Text fontWeight="bold" mb={1}>{s.title}</Text>
            <Text fontSize="sm" opacity={0.75}>{s.body}</Text>
          </Box>
        </motion.div>
      ))}
    </SimpleGrid>

    <HStack justify="center" spacing={4} mt={8} fontSize="xs" opacity={0.6} flexWrap="wrap">
      <Text>🗳 Upvotes</Text>
      <Text>🎙 Present mode</Text>
      <Text>👥 Authors</Text>
      <Text>🐢 Slow mode</Text>
      <Text>📥 CSV export</Text>
      <Text>🔔 Host alerts</Text>
      <Text>🌐 Decentralized (Gun.js)</Text>
    </HStack>
  </Box>
);

export default function Home() {
  const [thread] = useAtom(threadIdAtom);
  const [search, setSearch] = useAtom(searchAtom);
  const [sortMode, setSortMode] = useAtom(sortModeAtom);
  const [statusFilter, setStatusFilter] = useAtom(statusFilterAtom);
  const [, setMyOnly] = useAtom(myOnlyAtom);
  const [, setAuthorFilter] = useAtom(authorFilterAtom);
  const router = useRouter();

  // reset ephemeral list controls when leaving a room (sort/filter/
  // search are NOT reset here — the URL owns them, see below)
  React.useEffect(() => {
    if (!thread) {
      setMyOnly(false);
      setAuthorFilter(null);
    }
  }, [thread, setMyOnly, setAuthorFilter]);

  // Shareable view state: ?sort=&filter=&q= in the URL are the source of
  // truth. Reader: on navigation, the query wins over the atoms.
  // Writer: when the user changes a control, router.replace the query
  // (no history spam, defaults omitted, present + hash preserved).
  // The suppress ref keeps the writer from firing in the same commit
  // the reader syncs the atoms from a fresh URL.
  const suppressViewWriteRef = React.useRef(false);
  // Reader: runs ONLY on navigation (asPath change) — never on atom
  // changes, or it would revert a user's control change against the
  // not-yet-updated URL. When it moves the atoms, it suppresses the
  // writer run those moves trigger.
  React.useEffect(() => {
    if (!router.isReady) return;
    const v = parseLocation(router.asPath); // state is DERIVED from the URL
    let changed = false;
    if (v.sort !== sortMode) { setSortMode(v.sort); changed = true; }
    if (v.filter !== statusFilter) { setStatusFilter(v.filter); changed = true; }
    if (v.q !== search) { setSearch(v.q); changed = true; }
    if (changed) suppressViewWriteRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.asPath, router.isReady]);

  React.useEffect(() => {
    if (!router.isReady) return;
    if (suppressViewWriteRef.current) {
      suppressViewWriteRef.current = false;
      return;
    }
    const current = parseViewQuery(router.asPath);
    if (current.sort === sortMode && current.filter === statusFilter && current.q === search) return;
    const path = router.asPath.split(/[?#]/)[0] || '/';
    const hashIdx = router.asPath.indexOf('#');
    const hash = hashIdx >= 0 ? router.asPath.slice(hashIdx) : '';
    const qs = buildViewQuery({ sort: sortMode, filter: statusFilter, present: current.present, q: search });
    router.replace(path + (qs ? `?${qs}` : '') + hash, undefined, { shallow: true, scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortMode, statusFilter, search, router.isReady]);

  // entering (or leaving) a room is a view change — start at the top
  // instead of wherever the landing page left the scroll position
  React.useEffect(() => {
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
  }, [thread]);

  // ?present=1 — projector view showing only the spotlighted question, live.
  const present = React.useMemo(
    () => parseLocation(router.asPath).present,
    [router.asPath]
  );

  return (
    <Layout>
      {thread && present ? (
        <PresentView />
      ) : (
        <>
          {!thread && <Hero />}
          <ThreadMeta />
          {thread && <RoomHeader />}
          {thread && <Spotlight />}
          <AddPost />
          <Box mt={4} />
          {!thread && (
            <Text fontSize="xs" opacity={0.55} mb={3} textTransform="uppercase" letterSpacing="wider">
              Public board — anyone can post
            </Text>
          )}
          {thread && <PollsSection />}
          <PostList />
          {/* spacer so the fixed composer never covers the last question */}
          {thread && <Box h="130px" />}
        </>
      )}
    </Layout>
  );
}
