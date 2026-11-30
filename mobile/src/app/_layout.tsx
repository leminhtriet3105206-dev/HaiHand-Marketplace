import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useOnline } from '../api/client';
import { SessionProvider, useSession } from '../auth/SessionContext';
import { colors } from '../theme';

function AppStack() {
  const { ready } = useSession();
  if (!ready) return <View style={styles.loading}><ActivityIndicator color={colors.orange} /></View>;
  return <Stack screenOptions={{ headerShown: false }} />;
}

function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return <SafeAreaView edges={['bottom']} style={styles.offline} accessibilityLiveRegion="polite">
    <Text style={styles.offlineText}>Mất kết nối máy chủ · đang hiển thị dữ liệu đã lưu</Text>
  </SafeAreaView>;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style="dark" />
        <AppStack />
        <OfflineBanner />
      </SessionProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  offline: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#3F3F46' },
  offlineText: { color: '#FFFFFF', textAlign: 'center', fontSize: 12, fontWeight: '600', paddingVertical: 6 },
});
