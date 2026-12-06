import { Modal, View, Text, Pressable, ScrollView, KeyboardAvoidingView, Platform, useWindowDimensions, type ModalProps } from 'react-native';
import { cn } from '../../lib/utils';
import { BlurBackdrop } from './BlurBackdrop';

interface DialogProps extends Omit<ModalProps, 'children'> {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
}

export function Dialog({ open, onClose, children, className, ...props }: DialogProps) {
  const { height: windowHeight } = useWindowDimensions();

  return (
    <Modal
      visible={open}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      {...props}
    >
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Pressable
          className="flex-1 items-center justify-center"
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close dialog"
        >
          <BlurBackdrop />
          <Pressable
            className={cn(
              'mx-6 w-full max-w-sm rounded-xl bg-surface-raised dark:bg-dark-surface-raised p-6 shadow-xl',
              className,
            )}
            style={{ maxHeight: windowHeight * 0.8 }}
            onPress={(e) => e.stopPropagation()}
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {children}
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function DialogTitle({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Text className={cn('text-lg font-semibold text-ink-primary dark:text-dark-ink-primary', className)}>
      {children}
    </Text>
  );
}

export function DialogDescription({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Text className={cn('mt-1 text-sm text-ink-tertiary dark:text-dark-ink-tertiary', className)}>
      {children}
    </Text>
  );
}
