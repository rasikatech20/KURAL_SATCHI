import { SafeAreaView } from 'react-native-safe-area-context';
import { StyleSheet, Text, View } from 'react-native';

export default function FavouritesScreen() {
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.content}>
        <Text style={styles.eyebrow}>KURAL SATCHI</Text>
        <Text style={styles.title}>Favourites</Text>
        <Text style={styles.subtitle}>Keep the templates you reach for most close at hand.</Text>
        <View style={styles.placeholder}>
          <Text style={styles.placeholderIcon}>♡</Text>
          <Text style={styles.placeholderText}>Your favourites will appear here</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#FFFFFF' },
  content: { flex: 1, width: '100%', maxWidth: 520, alignSelf: 'center', padding: 24, paddingTop: 32 },
  eyebrow: { color: '#087F78', fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: '#173A3A', fontSize: 30, fontWeight: '800', marginTop: 8 },
  subtitle: { color: '#647C7C', fontSize: 15, lineHeight: 22, marginTop: 8 },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  placeholderIcon: { color: '#087F78', fontSize: 38 },
  placeholderText: { color: '#647C7C', fontSize: 16, fontWeight: '600' },
});