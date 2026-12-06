import { useEffect, useState } from 'react';
import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

export type BiometricLabel = 'Face ID' | 'Touch ID' | 'Biometric Lock';

export async function detectBiometricLabel(): Promise<BiometricLabel> {
  if (Platform.OS === 'web') return 'Biometric Lock';
  try {
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
    if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
      return 'Face ID';
    }
    if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
      return 'Touch ID';
    }
  } catch {
    // fall through
  }
  return 'Biometric Lock';
}

/**
 * React hook that resolves the device's biometric label once on mount.
 * Returns 'Face ID', 'Touch ID', or 'Biometric Lock' (fallback).
 */
export function useBiometricLabel(): BiometricLabel {
  const [label, setLabel] = useState<BiometricLabel>('Biometric Lock');
  useEffect(() => {
    let cancelled = false;
    detectBiometricLabel().then((next) => {
      if (!cancelled) setLabel(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return label;
}
