import { CheckIcon, CloseIcon, DeleteIcon, EditIcon } from "@chakra-ui/icons";
import {
  Badge,
  Box,
  HStack,
  Text,
  Textarea,
  useDisclosure,
  VStack,
} from "@chakra-ui/react";
import { Button, Field } from "@dawn-studio/components/react";
import { useAtom } from "jotai";
import { useRouter } from "next/router";
import React from "react";
import { loadHeap, makeHeapItem, saveHeap } from "../libs/heap";
import { timeAgo } from "../libs/helpers";
import { heapDraftAtom, threadIdAtom } from "../libs/jotaiAtoms";
import { isReservedSegment, roomPath } from "../libs/url";
import AppDialog from "./AppDialog";

// 🧠 Thought Heap — private quick-capture scratchpad.
// Born from Hector's philosophy-meetup story: strangers discussing, one
// speaker at a time, thoughts held and risked forgotten. Park a thought here
// in one tap, turn it into a question when it's your turn.
//
// Privacy: localStorage ONLY, never the Gun graph (see src/libs/heap.js).

const HeapItem = ({ item, onPromote, onUpdate, onDelete }) => {
  const [editing, setEditing] = React.useState(false);
  const [editText, setEditText] = React.useState(item.text);

  const saveEdit = () => {
    const text = editText.trim();
    if (text && text !== item.text) onUpdate(item.id, text);
    setEditing(false);
  };

  return (
    <Box layerStyle="glass" borderRadius="xl" p={3} w="100%" minW={0}>
      <HStack spacing={2} mb={2} flexWrap="wrap">
        <Badge colorScheme="purple" borderRadius="full" px={2} flexShrink={0}>
          {item.room === 'lobby' ? '🏠 lobby' : `🏠 ${item.room}`}
        </Badge>
        <Text fontSize="xs" opacity={0.55} flexShrink={0}>
          {timeAgo(item.createdAt)}
        </Text>
      </HStack>

      {editing ? (
        <VStack spacing={2} align="stretch" w="100%" minW={0}>
          <Textarea
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); saveEdit(); } }}
            rows={3}
            fontSize="md"
            minW={0}
            autoFocus
          />
          <HStack spacing={2} justifyContent="flex-end">
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={saveEdit}>
              <CheckIcon />
              Save
            </Button>
          </HStack>
        </VStack>
      ) : (
        <>
          <Text fontSize="md" mb={3} minW={0} wordBreak="break-word" whiteSpace="pre-wrap">
            {item.text}
          </Text>
          <HStack spacing={2} flexWrap="wrap">
            <Button
              variant="primary"
              size="sm"
              onClick={() => onPromote(item)}
              title="Load into the queue composer as a draft (not posted yet)"
              style={{ flexShrink: 0 }}
            >
              → Question
            </Button>
            <Button
              iconOnly
              variant="ghost"
              size="sm"
              aria-label="edit thought"
              title="Edit"
              onClick={() => { setEditText(item.text); setEditing(true); }}
              style={{ flexShrink: 0 }}
            >
              <EditIcon />
            </Button>
            <Button
              iconOnly
              variant="ghost"
              size="sm"
              aria-label="delete thought"
              title="Delete"
              onClick={() => {
                if (window.confirm('Delete this thought?')) onDelete(item.id);
              }}
              style={{ color: 'var(--dc-error)', flexShrink: 0 }}
            >
              <DeleteIcon />
            </Button>
          </HStack>
        </>
      )}
    </Box>
  );
};

const ThoughtHeapButton = () => {
  const { isOpen, onOpen, onClose } = useDisclosure();
  const router = useRouter();
  const [thread] = useAtom(threadIdAtom);
  const [, setHeapDraft] = useAtom(heapDraftAtom);
  const [items, setItems] = React.useState([]);
  const [capture, setCapture] = React.useState('');
  const captureRef = React.useRef(null);

  // Refresh from localStorage every time the drawer opens (heap can change
  // across tabs) and after any mutation.
  const refresh = React.useCallback(() => {
    setItems(loadHeap().toSorted((a, b) => b.createdAt - a.createdAt));
  }, []);
  React.useEffect(() => {
    if (isOpen) refresh();
  }, [isOpen, refresh]);

  const persist = (next) => {
    saveHeap(next);
    refresh();
  };

  const park = () => {
    const text = capture.trim();
    if (!text) return;
    persist([makeHeapItem(text, thread), ...loadHeap()]);
    setCapture('');
    // Keep the drawer open + refocus so the next thought is one tap away.
    captureRef.current?.focus();
  };

  const promote = (item) => {
    // Fill the composer as a DRAFT — never auto-post, let him edit first.
    // Never yank the user out of their current room: if they're in a room,
    // the question is drafted HERE regardless of where the thought was
    // parked (a lobby-parked thought used to dump them back to the home
    // page — that was the bug). Only navigate when on the home page and
    // the item belongs to a room.
    const target = item.room === 'lobby' ? '' : item.room;
    if (!thread && target && !isReservedSegment(target)) router.push(roomPath(target));
    setHeapDraft({ text: item.text });
    onClose();
  };

  const update = (id, text) =>
    persist(loadHeap().map((it) => (it.id === id ? { ...it, text } : it)));

  const remove = (id) =>
    persist(loadHeap().filter((it) => it.id !== id));

  const clearAll = () => {
    if (items.length && window.confirm(`Delete all ${items.length} parked thoughts?`)) {
      persist([]);
    }
  };

  return (
    <>
      <Box position="relative" flexShrink={0}>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Thought heap — park a thought before you forget it"
          title="🧠 Thought heap — your private scratchpad (stays on this device)"
          onClick={onOpen}
        >
          <Text fontSize="lg" lineHeight={1}>🧠</Text>
          Heap
        </Button>
        {items.length > 0 && (
          <Badge
            position="absolute"
            top="-4px"
            right="-4px"
            colorScheme="purple"
            borderRadius="full"
            fontSize="10px"
            minW="18px"
            h="18px"
            display="flex"
            alignItems="center"
            justifyContent="center"
            pointerEvents="none"
          >
            {items.length > 99 ? '99+' : items.length}
          </Badge>
        )}
      </Box>

      <AppDialog sheet isOpen={isOpen} onClose={onClose} title="🧠 Thought Heap">
        <Text fontSize="xs" opacity={0.7} mb={3}>
          private — stays on this device
        </Text>
        {/* Quick capture — one tap, no room switching, no confirmation */}
        <HStack spacing={2} mb={4} w="100%" align="flex-end">
          <Field
            label="New thought"
            ref={captureRef}
            data-autofocus
            value={capture}
            onChange={(e) => setCapture(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) park(); }}
            placeholder={thread ? `Park a thought for “${thread}”…` : 'Park a thought…'}
            style={{ flex: 1, minWidth: 0 }}
          />
          <Button
            variant="primary"
            size="lg"
            onClick={park}
            disabled={!capture.trim()}
            aria-label="Park this thought"
            style={{ flexShrink: 0 }}
          >
            Park
          </Button>
        </HStack>

        {items.length === 0 ? (
          <Box textAlign="center" py={8} px={2} opacity={0.75}>
            <Text fontSize="3xl" mb={3}>🧠</Text>
            <Text fontSize="md" mb={1} fontWeight="semibold">
              Heard something that sparked a thought?
            </Text>
            <Text fontSize="sm" opacity={0.7}>
              Park it here while someone else has the floor — turn it
              into a question when it&apos;s your turn.
            </Text>
          </Box>
        ) : (
          <VStack spacing={3} align="stretch" w="100%" minW={0} mb={4}>
            {items.map((item) => (
              <HeapItem
                key={item.id}
                item={item}
                onPromote={promote}
                onUpdate={update}
                onDelete={remove}
              />
            ))}
          </VStack>
        )}

        {items.length > 0 && (
          <Box textAlign="center">
            <Button variant="ghost" size="sm" onClick={clearAll} style={{ color: 'var(--dc-error)' }}>
              <CloseIcon />
              Clear all ({items.length})
            </Button>
          </Box>
        )}
      </AppDialog>
    </>
  );
};

export default ThoughtHeapButton;
