import fs from 'node:fs';
import path from 'node:path';
import type { ConfigContext, ExpoConfig } from 'expo/config';

const EAS_PROJECT_ID = 'ba16eba7-e1e1-482b-b855-e7b53c273af7';

export default ({ config }: ConfigContext): ExpoConfig => {
  const variant = process.env.APP_VARIANT === 'driver' ? 'driver' : 'rider';
  const appMode = process.env.APP_MODE ?? 'live';
  const apiUrl = process.env.API_URL?.trim();
  if (apiUrl) {
    const parsedApiUrl = new URL(apiUrl);
    if (
      (parsedApiUrl.protocol !== 'http:' && parsedApiUrl.protocol !== 'https:') ||
      parsedApiUrl.pathname !== '/' ||
      parsedApiUrl.search ||
      parsedApiUrl.hash ||
      parsedApiUrl.username ||
      parsedApiUrl.password
    ) {
      throw new Error('API_URL must be an HTTP(S) origin without credentials or a path');
    }
  }

  if (appMode !== 'live' && appMode !== 'demo') {
    throw new Error('APP_MODE must be "live" or "demo"');
  }

  const androidGoogleServices = './firebase/google-services.json';
  const iosGoogleServices = './firebase/GoogleService-Info.plist';
  const hasAndroidGoogleServices = fs.existsSync(path.resolve(__dirname, androidGoogleServices));
  const hasIosGoogleServices = fs.existsSync(path.resolve(__dirname, iosGoogleServices));

  return {
    ...config,
    owner: 'herway202',
    name: variant === 'driver' ? 'HerWay Captain' : 'HerWay',
    slug: variant === 'driver' ? 'herway-captain' : 'herway',
    scheme: variant === 'driver' ? 'herway-driver' : 'herway',
    plugins: [
      ...(config.plugins ?? ['expo-router']),
      '@react-native-google-signin/google-signin',
      '@react-native-firebase/app',
      '@react-native-firebase/auth'
    ],
    android: {
      package: variant === 'driver' ? 'com.herway.herWay.captain' : 'com.herway.her_way',
      ...(hasAndroidGoogleServices ? { googleServicesFile: androidGoogleServices } : {}),
      adaptiveIcon: { backgroundColor: '#285B49' },
      permissions: ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION'],
      ...(process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY
        ? {
            config: {
              googleMaps: {
                apiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY
              }
            }
          }
        : {})
    },
    ios: {
      bundleIdentifier: variant === 'driver' ? 'com.herway.herWay.captain' : 'com.herway.herWay',
      ...(hasIosGoogleServices ? { googleServicesFile: iosGoogleServices } : {})
    },
    extra: {
      ...config.extra,
      appVariant: variant,
      appMode,
      firebaseWebApiKey:
        process.env.FIREBASE_WEB_API_KEY ?? 'AIzaSyCwXSB6Stts_a_z1qLR5YOL24TyETj7CHQ',
      firebaseAuthDomain:
        process.env.FIREBASE_WEB_AUTH_DOMAIN ?? 'herway-app-f6e0f.firebaseapp.com',
      firebaseProjectId: process.env.FIREBASE_PROJECT_ID ?? 'herway-app-f6e0f',
      firebaseAppId: process.env.FIREBASE_APP_ID ?? '1:399711586983:web:458cd8b8c59378e45da982',
      firebaseWebClientId:
        process.env.FIREBASE_WEB_CLIENT_ID ??
        '399711586983-oq4u3t3hfvi6pd6vmii441ff877u75og.apps.googleusercontent.com',
      ...(apiUrl ? { apiUrl } : {}),
      eas: {
        projectId: process.env.EAS_PROJECT_ID ?? EAS_PROJECT_ID
      }
    }
  };
};
