import { Redirect } from 'expo-router';

import { useAuth } from '@/contexts/auth-context';

export default function IndexScreen() {
  const { session } = useAuth();
  return <Redirect href={session ? '/dashboard' : '/login'} />;
}
