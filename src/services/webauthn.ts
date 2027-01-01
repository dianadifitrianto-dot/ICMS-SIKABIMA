import type { BiometricCredential } from '../types/attendance';

const STORAGE_KEY = 'sikabima_biometric_credentials_v1';

function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBuffer(base64url: string): ArrayBuffer {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function detectDeviceLabel(): string {
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return 'iPhone (Touch ID / Face ID)';
  if (/iPad/i.test(ua)) return 'iPad (Biometrik)';
  if (/Android/i.test(ua)) return 'Android (Sidik Jari)';
  if (/Mac OS X/i.test(ua)) return 'Mac (Touch ID)';
  if (/Windows/i.test(ua)) return 'Windows Hello';
  return 'Perangkat Biometrik';
}

export async function checkBiometricSupport(): Promise<{
  supported: boolean;
  reason?: string;
}> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential) {
    return {
      supported: false,
      reason: 'Browser ini belum mendukung WebAuthn / sensor sidik jari perangkat.',
    };
  }
  if (!window.isSecureContext) {
    return {
      supported: false,
      reason: 'Fitur sidik jari membutuhkan koneksi aman (HTTPS).',
    };
  }
  try {
    const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    if (!available) {
      return {
        supported: false,
        reason:
          'Sensor sidik jari/biometrik perangkat tidak terdeteksi. Gunakan laptop dengan Touch ID/Windows Hello atau smartphone.',
      };
    }
    return { supported: true };
  } catch {
    return {
      supported: false,
      reason: 'Tidak dapat memeriksa ketersediaan sensor biometrik pada lingkungan ini.',
    };
  }
}

export function getRegisteredCredentials(): BiometricCredential[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getCredentialForEmail(email: string): BiometricCredential | null {
  const target = email.trim().toLowerCase();
  return (
    getRegisteredCredentials().find((item) => item.email.toLowerCase() === target) || null
  );
}

function saveCredentials(list: BiometricCredential[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export function removeCredentialForEmail(email: string): void {
  const target = email.trim().toLowerCase();
  const next = getRegisteredCredentials().filter(
    (item) => item.email.toLowerCase() !== target
  );
  saveCredentials(next);
}

/**
 * Registers a real platform WebAuthn passkey/fingerprint credential bound to the user's Google email.
 */
export async function registerFingerprintForEmail(
  email: string,
  displayName: string
): Promise<BiometricCredential> {
  const support = await checkBiometricSupport();
  if (!support.supported) {
    throw new Error(support.reason || 'Biometrik perangkat tidak tersedia.');
  }

  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const userId = new TextEncoder().encode(email.trim().toLowerCase()).slice(0, 64);

  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: {
        name: 'SIKABIMA Portal Absensi',
      },
      user: {
        id: userId,
        name: email.trim().toLowerCase(),
        displayName: displayName || email.split('@')[0],
      },
      pubKeyCredParams: [
        { alg: -7, type: 'public-key' }, // ES256
        { alg: -257, type: 'public-key' }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60000,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('Pendaftaran sidik jari dibatalkan.');
  }

  const entry: BiometricCredential = {
    credentialId: bufferToBase64Url(credential.rawId),
    email: email.trim().toLowerCase(),
    displayName: displayName || email.split('@')[0],
    deviceLabel: detectDeviceLabel(),
    createdAt: new Date().toISOString(),
  };

  const current = getRegisteredCredentials().filter(
    (item) => item.email.toLowerCase() !== entry.email
  );
  saveCredentials([entry, ...current]);
  return entry;
}

/**
 * Verifies the user's fingerprint / biometric via WebAuthn for the given email.
 */
export async function verifyFingerprintForEmail(
  email: string
): Promise<BiometricCredential> {
  const entry = getCredentialForEmail(email);
  if (!entry) {
    throw new Error('Email ini belum memiliki sidik jari terdaftar pada perangkat ini.');
  }

  const support = await checkBiometricSupport();
  if (!support.supported) {
    throw new Error(support.reason || 'Biometrik perangkat tidak tersedia.');
  }

  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge,
      allowCredentials: [
        {
          id: base64UrlToBuffer(entry.credentialId),
          type: 'public-key',
          transports: ['internal'],
        },
      ],
      userVerification: 'required',
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error('Verifikasi sidik jari dibatalkan.');
  }

  return entry;
}

export function formatWebAuthnError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError') {
      return 'Pemindaian sidik jari dibatalkan, waktu habis, atau diblokir oleh kebijakan browser/iframe.';
    }
    if (err.name === 'SecurityError') {
      return 'Sensor biometrik diblokir pada konteks ini. Buka aplikasi di tab penuh HTTPS untuk memakai sidik jari perangkat.';
    }
    if (err.name === 'InvalidStateError') {
      return 'Sidik jari untuk email ini sudah terdaftar pada perangkat ini.';
    }
    if (err.name === 'NotSupportedError') {
      return 'Perangkat atau browser tidak mendukung autentikasi sidik jari platform.';
    }
  }
  return err instanceof Error ? err.message : 'Gagal melakukan verifikasi sidik jari.';
}
