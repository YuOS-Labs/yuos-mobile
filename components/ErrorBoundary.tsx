import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { Icon, type IconName } from './ui/Icon';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('App Error:', error, info);
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            padding: 32,
            backgroundColor: '#FFFFFF',
          }}
        >
          <Icon name="error" size={64} color="#EF4444" />
          <Text
            style={{
              fontSize: 20,
              fontWeight: '700',
              color: '#111827',
              marginTop: 16,
              textAlign: 'center',
            }}
          >
            Something went wrong
          </Text>
          <Text
            style={{
              fontSize: 14,
              color: '#6B7280',
              marginTop: 8,
              textAlign: 'center',
              lineHeight: 20,
            }}
          >
            The app encountered an unexpected error. Please try again.
          </Text>
          <Pressable
            onPress={this.handleRetry}
            style={{
              marginTop: 24,
              paddingHorizontal: 24,
              paddingVertical: 12,
              backgroundColor: '#005CFE',
              borderRadius: 12,
            }}
          >
            <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '600' }}>
              Try Again
            </Text>
          </Pressable>
        </View>
      );
    }
    return this.props.children;
  }
}
