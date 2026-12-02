import { Redirect } from 'expo-router';

export default function WorkCircleRedirect() {
  return <Redirect href={{ pathname: '/ride-share', params: { tab: 'circles' } }} />;
}
