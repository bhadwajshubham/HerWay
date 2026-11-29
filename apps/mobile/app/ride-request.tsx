import { Redirect, useLocalSearchParams } from 'expo-router';

export default function RideRequestScreen() {
  const params = useLocalSearchParams<{
    destination?: string;
    lat?: string;
    lon?: string;
    pickupMode?: string;
  }>();

  if (params.destination && params.destination.trim().length >= 3) {
    return (
      <Redirect
        href={{
          pathname: '/ride-options',
          params: {
            destination: params.destination,
            lat: params.lat ?? '',
            lon: params.lon ?? '',
            pickupMode: params.pickupMode ?? ''
          }
        }}
      />
    );
  }

  return <Redirect href="/destination" />;
}