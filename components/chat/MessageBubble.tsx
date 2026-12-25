import { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { MenuView } from '@react-native-menu/menu';
import ReAnimated, { withSpring, withTiming } from 'react-native-reanimated';
import { DURATION, SPRING } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';
import { copyToClipboard } from '../../lib/clipboard';
import { fileLinks, withoutFileLinkLines } from '../../lib/fileLinks';
import type { Message } from '../../types';
import { Icon } from '../ui/Icon';
import { Tap, rise } from '../ui/motion';
import { FileCard } from './FileCard';
import { ImageViewer } from './ImageViewer';
import { LinkifiedText } from './LinkifiedText';
import { EDGE, MarkdownRenderer } from './MarkdownRenderer';

/** Entering animation of a message just sent: springs up from where it was written. */
const sent = () => {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 28 }, { scale: 0.88 }] },
    animations: {
      opacity: withTiming(1, { duration: DURATION.fast }),
      transform: [{ translateY: withSpring(0, SPRING.gentle) }, { scale: withSpring(1, SPRING.gentle) }],
    },
  };
};

/** A reply comes in lumps; this pen writes it out evenly, hurries once it has ended, and runs on until its last letters are dry. */
function Reply({ text, writing }: { text: string; writing: boolean }) {
  const end = text.length + EDGE;
  const [pen, setPen] = useState(end);
  useEffect(() => {
    if (pen >= end) return;
    const timer = setTimeout(() => setPen(pen + Math.ceil((end - pen) / (writing ? 8 : 3))), 32);
    return () => clearTimeout(timer);
  }, [pen, end, writing]);
  const live = writing || pen < end;
  return (
    <MarkdownRenderer
      // Not half of an emoji.
      content={live ? text.slice(0, pen).replace(/[\uD800-\uDBFF]$/, '') : text}
      edge={live ? Math.min(EDGE, Math.max(0, pen - text.length)) : undefined}
    />
  );
}

export const MessageBubble = memo(function MessageBubble({ message, isGroupEnd }: { message: Message; isGroupEnd: boolean }) {
  const colors = useThemeColors();
  const [viewing, setViewing] = useState(-1);
  // One that is scrolled back to doesn't move in again.
  const [fresh] = useState(() => Date.now() - Date.parse(message.timestamp) < 2000);
  const { content, attachments } = message;
  const mine = message.role === 'user';
  const files = useMemo(() => fileLinks(content), [content]);
  const text = useMemo(() => {
    // Attachments show as pictures, so their Markdown copies go.
    const bare = attachments?.length ? content.replace(/!\[.*?\]\(.*?\)\n?/g, '').trim() : content;
    return mine ? withoutFileLinkLines(bare) : bare;
  }, [content, attachments, mine]);
  const side = attachments?.length === 1 ? 200 : 120;

  if (!text && !attachments?.length && !files.length) return null;
  return (
    <ReAnimated.View
      entering={fresh ? (mine ? sent : rise(0, 10)) : undefined}
      style={[
        { gap: 6, marginBottom: isGroupEnd ? 18 : 6 },
        mine && { alignSelf: 'flex-end', alignItems: 'flex-end', maxWidth: '80%', transformOrigin: 'bottom right' },
      ]}
      accessibilityLabel={`${mine ? 'You' : 'Assistant'}: ${content}`}
    >
      {!!attachments?.length && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: mine ? 'flex-end' : 'flex-start', gap: 6 }}>
          {attachments.map((picture, i) => (
            <Tap key={picture.uri} onPress={() => setViewing(i)} scaleTo={0.97} accessibilityLabel="View picture">
              <Image
                source={{ uri: picture.uri }}
                style={{ width: side, height: side, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glass.hairline }}
                contentFit="cover"
                cachePolicy="memory-disk"
                recyclingKey={picture.uri}
                transition={150}
              />
            </Tap>
          ))}
        </View>
      )}

      {!!text && (
        <MenuView
          // Room for the card a reply lifts off as.
          style={!mine && { margin: -12 }}
          shouldOpenOnLongPress
          actions={[{ id: 'copy', title: 'Copy', image: 'doc.on.doc' }]}
          onPressAction={() => copyToClipboard(text)}
        >
          {mine ? (
            <View
              className="bg-chat-user-bubble dark:bg-dark-chat-user-bubble"
              style={{ borderRadius: 20, borderCurve: 'continuous', paddingHorizontal: 14, paddingVertical: 9 }}
            >
              <LinkifiedText style={{ fontSize: 16, lineHeight: 22, color: colors.chat.userText }}>{text}</LinkifiedText>
            </View>
          ) : (
            <View style={{ padding: 12, borderRadius: 24, borderCurve: 'continuous', backgroundColor: colors.surface.page }}>
              {message.status === 'error' ? (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Icon name="error" size={20} color={colors.status.error} />
                  <LinkifiedText style={{ flex: 1, fontSize: 15, lineHeight: 21, color: colors.ink.secondary }}>{text}</LinkifiedText>
                </View>
              ) : (
                <Reply text={text} writing={message.status === 'streaming'} />
              )}
            </View>
          )}
        </MenuView>
      )}

      {files.map((file) => (
        <FileCard key={file.path} name={file.name} path={file.path} />
      ))}

      {viewing >= 0 && (
        <ImageViewer
          images={attachments!.map(({ uri }) => ({ uri }))}
          initialIndex={viewing}
          visible
          onClose={() => setViewing(-1)}
        />
      )}
    </ReAnimated.View>
  );
}, (a, b) =>
  // An agent chat rebuilds its messages with every event.
  a.isGroupEnd === b.isGroupEnd &&
  a.message.content === b.message.content &&
  a.message.status === b.message.status &&
  a.message.attachments === b.message.attachments);
