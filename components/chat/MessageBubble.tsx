import { memo, useState, useMemo, useCallback, useRef } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import ReAnimated, { FadeInUp } from 'react-native-reanimated';
import { Icon, type IconName } from '../ui/Icon';
import * as Haptics from 'expo-haptics';
import { cn } from '../../lib/utils';
import { copyToClipboard } from '../../lib/clipboard';
import { PlanCard } from './PlanCard';
import { WaitingIndicator } from './WaitingIndicator';
import { ExecutionFooter } from './ExecutionFooter';
import { MarkdownRenderer } from './MarkdownRenderer';
import { LinkifiedText } from './LinkifiedText';
import { ImageViewer } from './ImageViewer';
import { FileCard } from './FileCard';
import { BubbleActionMenu, type BubbleAction, type BubbleAnchor } from './BubbleActionMenu';
import { fileLinks, withoutFileLinkLines } from '../../lib/fileLinks';
import type { Message } from '../../types';

const ANIMATION_RECENCY_MS = 2000;
const ENTER_ANIMATION = FadeInUp.springify().damping(18).stiffness(150);

interface Props {
  message: Message;
  isGroupEnd?: boolean;
  isGroupStart?: boolean;
  onApprove?: (messageId: string) => void;
  onReject?: (messageId: string) => void;
  onApprovalRespond?: (messageId: string, response: string) => void;
  selectionMode?: boolean;
  isSelected?: boolean;
  onSelect?: (messageId: string) => void;
  onEnterSelection?: (messageId: string) => void;
  onDelete?: (messageId: string) => void;
}

/**
 * radius. The design is built on straight hairlines and square
 * edges, so an 18px capsule read as a leftover from the card UI. 4px keeps
 * the block feeling deliberate without reintroducing a pill.
 */
function getBubbleRadius(_isUser: boolean, _isGroupStart: boolean, _isGroupEnd: boolean) {
  const R = 4;
  return {
    borderTopLeftRadius: R,
    borderTopRightRadius: R,
    borderBottomRightRadius: R,
    borderBottomLeftRadius: R,
  };
}

function MessageBubbleInner({
  message,
  isGroupEnd = true,
  isGroupStart = true,
  onApprove,
  onReject,
  onApprovalRespond,
  selectionMode = false,
  isSelected = false,
  onSelect,
  onEnterSelection,
  onDelete,
}: Props) {
  const isUser = message.role === 'user';
  const isError = message.status === 'error';
  const isStreaming = message.status === 'streaming';
  const hasPlan = !!message.plan;
  const hasWaiting = !!message.waitingState;
  const hasMeta = !!message.executionMeta;
  const isComplete = message.status === 'complete';

  const isRecent =
    Date.now() - new Date(message.timestamp).getTime() < ANIMATION_RECENCY_MS;

  const [viewerIndex, setViewerIndex] = useState(-1);

  const handleCopy = useCallback(() => {
    copyToClipboard(message.content?.trim() || '');
  }, [message.content]);

  const handleSelect = useCallback(() => {
    onEnterSelection?.(message.id);
  }, [message.id, onEnterSelection]);

  const handleDelete = useCallback(() => {
    onDelete?.(message.id);
  }, [message.id, onDelete]);

  const handlePress = useCallback(() => {
    if (selectionMode) {
      onSelect?.(message.id);
    }
  }, [selectionMode, message.id, onSelect]);

  // Long-press context menu
  const anchorRef = useRef<View>(null);
  const [menuAnchor, setMenuAnchor] = useState<BubbleAnchor | null>(null);

  const handleLongPress = useCallback(() => {
    if (selectionMode) return;
    anchorRef.current?.measureInWindow((x, y, w, h) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setMenuAnchor({ x, y, w, h });
    });
  }, [selectionMode]);

  const menuActions = useMemo<BubbleAction[]>(() => {
    const list: BubbleAction[] = [];
    if (message.content?.trim()) list.push('copy');
    list.push('select');
    if (onDelete) list.push('delete');
    return list;
  }, [message.content, onDelete]);

  const handleMenuPick = useCallback(
    (id: BubbleAction) => {
      if (id === 'copy') handleCopy();
      else if (id === 'select') handleSelect();
      else if (id === 'delete') handleDelete();
    },
    [handleCopy, handleSelect, handleDelete],
  );

  const attachmentImages = useMemo(
    () => (message.attachments || []).map((att) => ({ uri: att.uri })),
    [message.attachments],
  );

  const content = useMemo(() => {
    const raw = message.content || '';
    // Attachments render as images, so drop their markdown copies.
    return message.attachments?.length ? raw.replace(/!\[.*?\]\(.*?\)\n?/g, '').trim() : raw;
  }, [message.content, message.attachments]);

  const files = useMemo(() => fileLinks(message.content || ''), [message.content]);
  // The user's own file links show only as cards.
  const userText = useMemo(
    () => (files.length ? withoutFileLinkLines(message.content || '') : message.content || ''),
    [files, message.content],
  );

  // Hide empty streaming bubble until first content arrives
  if (isStreaming && !message.content) {
    return null;
  }

  const radiusStyle = getBubbleRadius(isUser, isGroupStart, isGroupEnd);

  // Short plain-text assistant messages should shrink-wrap;
  // longer or markdown-rich content should fill available width.
  const contentLength = (message.content || '').length;
  // Only detect actual markdown formatting — not ordinary punctuation
  const hasMarkdown = /\*\*|__|```|^#{1,6}\s|^\s*[-*+]\s\S|^\s*\d+\.\s\S|\n/m.test(message.content || '');
  const isLongOrRich = !isUser && (contentLength > 60 || hasMarkdown);

  // The bubble view (shared between normal and selection layouts)
  const bubble = (
    <View
      className={cn(
        isError
          ? 'bg-status-error-bg dark:bg-dark-status-error-bg'
          : isUser
            ? 'bg-chat-user-bubble dark:bg-dark-chat-user-bubble'
            : // The assistant reply is the page, not an object on it: no
              // fill, no border. Only the user's turn gets a tinted block,
              // which is enough to tell the two speakers apart.
              '',
      )}
      style={[
        radiusStyle,
        isUser || isError ? styles.userPadding : styles.assistantPadding,
        { overflow: 'hidden' },
      ]}
    >
        {(() => {
          if (isUser || isError) {
            const text = isUser ? userText : message.content || '';
            return text ? (
              <LinkifiedText
                style={{ fontSize: 16, lineHeight: 24 }}
                className={cn(
                  isError
                    ? 'text-status-error dark:text-dark-status-error'
                    : 'text-ink-primary dark:text-dark-ink-primary',
                )}
              >
                {text}
              </LinkifiedText>
            ) : null;
          }

          return content ? <MarkdownRenderer content={content} /> : null;
        })()}

        {/* Attached images */}
        {message.attachments && message.attachments.length > 0 && (
          <View className={cn('flex-row flex-wrap gap-2', (isUser ? userText : content) ? 'mt-2' : '')}>
            {message.attachments.map((att, i) => (
              <Pressable key={att.uri} onPress={() => setViewerIndex(i)}>
                <Image
                  source={{ uri: att.uri }}
                  style={{
                    width: message.attachments!.length === 1 ? 200 : 120,
                    height: message.attachments!.length === 1 ? 200 : 120,
                    borderRadius: 12,
                  }}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  recyclingKey={att.uri}
                  transition={150}
                  accessibilityLabel="Tap to view image"
                />
              </Pressable>
            ))}
          </View>
        )}

        {files.length > 0 && (
          <View className={cn((isUser ? userText : content) || message.attachments?.length ? 'mt-2' : '')} style={{ gap: 6 }}>
            {files.map((file) => (
              <FileCard key={file.path} name={file.name} path={file.path} />
            ))}
          </View>
        )}
      </View>
    );

    return (
      <View
        className={cn(
          selectionMode
            ? '' // full width in selection mode
            : isUser ? 'self-end max-w-[78%]' : 'self-start',
          selectionMode
            ? ''
            : isLongOrRich ? 'w-[92%]' : (!isUser ? 'max-w-[92%]' : ''),
        )}
        style={{ marginBottom: isGroupEnd ? 12 : 2 }}
        accessibilityRole="text"
        accessibilityLabel={`${isUser ? 'You' : 'Assistant'}: ${message.content}`}
      >
        {!isUser && hasPlan && (
          <PlanCard plan={message.plan!} className="mb-1" />
        )}

        <View ref={anchorRef} collapsable={false}>
          <Pressable
            onPress={handlePress}
            onLongPress={handleLongPress}
            delayLongPress={300}
          >
            {selectionMode ? (
              <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                <View style={{ justifyContent: 'center', paddingRight: 8, paddingTop: 4 }}>
                  <Icon
                    name={isSelected ? 'check_circle.fill' : 'radio_button_unchecked'}
                    size={22}
                    color={isSelected ? '#005CFE' : '#9CA3AF'}
                  />
                </View>
                <View style={{ flex: 1, alignItems: isUser ? 'flex-end' : 'flex-start' }}>
                  {bubble}
                </View>
              </View>
            ) : (
              bubble
            )}
          </Pressable>
        </View>

        <BubbleActionMenu
          visible={!!menuAnchor}
          anchor={menuAnchor}
          actions={menuActions}
          onPick={handleMenuPick}
          onClose={() => setMenuAnchor(null)}
        />

        {/* Full-screen image viewer */}
        {viewerIndex >= 0 && (
          <ImageViewer
            images={attachmentImages}
            initialIndex={viewerIndex}
            visible={viewerIndex >= 0}
            onClose={() => setViewerIndex(-1)}
          />
        )}

        {!isUser && hasWaiting && (
          <WaitingIndicator
            waitingState={message.waitingState!}
            onRespond={onApprovalRespond ? (response: string) => onApprovalRespond(message.id, response) : undefined}
            onApprove={onApprove ? () => onApprove(message.id) : undefined}
            onReject={onReject ? () => onReject(message.id) : undefined}
            className="mt-1"
          />
        )}

        {!isUser && hasMeta && isGroupEnd && (
          <ExecutionFooter meta={message.executionMeta!} className="mt-1 ml-1" />
        )}
      </View>
    );
  }

const styles = StyleSheet.create({
  userPadding: { paddingVertical: 10, paddingHorizontal: 14 },
  // No fill behind the assistant turn, so it aligns to the page gutter
  // instead of being inset by padding that no longer separates anything.
  assistantPadding: { paddingVertical: 2, paddingHorizontal: 0 },
});

export const MessageBubble = memo(MessageBubbleInner, (prev, next) => {
  return (
    prev.message.content === next.message.content &&
    prev.message.status === next.message.status &&
    prev.message.toolCalls === next.message.toolCalls &&
    prev.message.plan === next.message.plan &&
    prev.message.waitingState === next.message.waitingState &&
    prev.message.executionMeta === next.message.executionMeta &&
    prev.message.attachments === next.message.attachments &&
    prev.message.metadata === next.message.metadata &&
    prev.isGroupEnd === next.isGroupEnd &&
    prev.isGroupStart === next.isGroupStart &&
    prev.onApprove === next.onApprove &&
    prev.onReject === next.onReject &&
    prev.onApprovalRespond === next.onApprovalRespond &&
    prev.selectionMode === next.selectionMode &&
    prev.isSelected === next.isSelected &&
    prev.onDelete === next.onDelete
  );
});
