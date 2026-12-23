import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Text,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import WebView from 'react-native-webview';

export default function HomeScreen() {
  const webViewRef = useRef<WebView<object>>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const hostUri = Constants.expoConfig?.hostUri;
  const host = hostUri?.split(':')[0];
  const siteUrl = process.env.EXPO_PUBLIC_SITE_URL ||
    (__DEV__ && host ? `http://${host}:5000/` : 'https://agrofarming.onrender.com/');

  const retryLoading = useCallback(() => {
    setHasError(false);
    setIsLoading(true);
    webViewRef.current?.reload();
  }, []);

  const handleExternalLink = useCallback((url: string) => {
    Linking.openURL(url).catch(() => {
      Alert.alert('Unable to open link', 'Check that your device has an app to handle this link.');
    });
  }, []);

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <WebView<object>
        ref={webViewRef}
        source={{ uri: siteUrl }}
        style={styles.webView}
        javaScriptEnabled
        domStorageEnabled
        originWhitelist={['http://*', 'https://*', 'tel:*', 'mailto:*']}
        onLoadStart={() => {
          setHasError(false);
          setIsLoading(true);
        }}
        onLoadEnd={() => setIsLoading(false)}
        onError={() => {
          setHasError(true);
          setIsLoading(false);
        }}
        onShouldStartLoadWithRequest={request => {
          if (request.url.startsWith('tel:') || request.url.startsWith('mailto:')) {
            handleExternalLink(request.url);
            return false;
          }
          return true;
        }}
      />
      {isLoading && !hasError && (
        <View style={styles.overlay}>
          <ActivityIndicator size="large" color="#287A32" />
          <Text style={styles.message}>Connecting to AgroFarming...</Text>
        </View>
      )}
      {hasError && (
        <View style={styles.overlay}>
          <Text style={styles.heading}>AgroFarming is unavailable</Text>
          <Text style={styles.message}>
            Check that your phone and computer are on the same Wi-Fi network and the website server is running.
          </Text>
          <TouchableOpacity style={styles.button} onPress={retryLoading}>
            <Text style={styles.buttonText}>Try again</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  webView: { flex: 1 },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#fff',
  },
  heading: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#205C28',
    textAlign: 'center',
  },
  message: {
    color: '#555',
    textAlign: 'center',
    marginTop: 16,
  },
  button: {
    backgroundColor: '#287A32',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 10,
    marginTop: 20,
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
});