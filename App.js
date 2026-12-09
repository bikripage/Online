import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, Text, View, FlatList, TouchableOpacity, Linking, Alert, TextInput, ActivityIndicator, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

const firebaseConfig = {
  apiKey: "AIzaSyCWquftO39vqj83ZtYqtF_sDfkHVNpjd3k",
  authDomain: "bikripage-3aba6.firebaseapp.com",
  projectId: "bikripage-3aba6",
  storageBucket: "bikripage-3aba6.firebasestorage.app",
  messagingSenderId: "900882116436",
  appId: "1:900882116436:web:8a521d0308347ddcccdc92",
};

if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}
const db = firebase.firestore();

// ✨ Notification Handler (Foreground + Lock Screen Alert)
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const isDeliveredAlert = notification?.request?.content?.data?.type === 'QR_DELIVERED';
    return {
      shouldShowAlert: true,
      shouldPlaySound: isDeliveredAlert ? true : false,
      shouldSetBadge: true,
    };
  },
});

// 👉 Push Token & Background Sound Setup
async function registerForPushNotificationsAsync() {
  let token;
  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;

  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== 'granted') {
    Alert.alert('Permission Denied', 'Notification permission zaroori hai alert pane ke liye!');
    return null;
  }

  try {
    token = (await Notifications.getExpoPushTokenAsync({
      projectId: 'f04fd7db-de71-48be-b31a-2e244b307168'
    })).data;
  } catch (e) {
    console.log("Push token error:", e);
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('orders', {
      name: 'Order Alerts',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF231F7C',
      sound: 'voice_alert.wav',
    });

    // ✨ Dedicated Lock-Screen Channel for QR Verified Deliveries (Custom confirm.mp3)
    await Notifications.setNotificationChannelAsync('delivered-orders-v2', {
      name: 'Delivered Order Alerts',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 300, 200, 300, 200, 300],
      lightColor: '#16A34A',
      sound: 'confirm.mp3',
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  }

  return token;
}

export default function App() {
  const [orders, setOrders] = useState([]);
  const [deliveredAlerts, setDeliveredAlerts] = useState([]);
  const [currentShopId, setCurrentShopId] = useState(null);
  const [currentShopName, setCurrentShopName] = useState(''); 
  const [shopIdInput, setShopIdInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isCheckingLogin, setIsCheckingLogin] = useState(true);

  const alertedDeliveredIdsRef = useRef(new Set());
  const deliveredMapRef = useRef({});

  // ✨ Helper: Build Prefilled Seller WhatsApp Message & Open Seller's WhatsApp
  const sendSellerDeliveredWhatsApp = async (order) => {
    if (!order) return;
    const custName = order.customerName || 'Customer';
    const custPhone = String(order.customerPhone || '').replace(/\D/g, '').slice(-10);
    const shopName = currentShopName || 'Our Store';
    const myOrdersLink = 'https://bikripage.github.io/Online/my-orders.html';

    const itemsList = (Array.isArray(order.items) && order.items.length > 0)
      ? order.items.map(i => `▪ ${i.qty}x ${i.name}`).join('\n')
      : '▪ Order Items';

    const msg = `✅ *Order Delivered!*\n\nDear ${custName},\n\nYour order from *${shopName}* has been successfully delivered.\n\n*Order Details:*\n${itemsList}\n\n🧾 *Download Your Official Bill:*\nYou can view your complete order summary and download your invoice from the 'My Orders' section here:\n${myOrdersLink}\n\nWe hope you enjoy your purchase. Thanks for shopping locally!`;

    try {
      await db.collection('orders').doc(order.id).update({
        waDeliveredSent: true
      });
    } catch (e) {
      console.log('Error updating waDeliveredSent:', e);
    }

    if (custPhone && custPhone.length === 10) {
      const waUrl = `https://wa.me/91${custPhone}?text=${encodeURIComponent(msg)}`;
      Linking.openURL(waUrl).catch((err) => {
        Alert.alert('WhatsApp Error', 'WhatsApp open nahi ho paya: ' + err.message);
      });
    } else {
      Alert.alert('No Phone Number', 'Is customer ka valid phone number available nahi hai.');
    }
  };

  useEffect(() => {
    const checkSavedCredentials = async () => {
      try {
        const savedId = await AsyncStorage.getItem('shopId');
        const savedName = await AsyncStorage.getItem('shopName');
        
        if (savedId) {
          setCurrentShopId(savedId);
          setCurrentShopName(savedName || 'My Shop');
          
          const pushToken = await registerForPushNotificationsAsync();
          if (pushToken) {
            db.collection('shops').doc(savedId).set({ expoPushToken: pushToken }, { merge: true });
          }
        }
      } catch (e) {
        console.log('Error reading credentials', e);
      }
      setIsCheckingLogin(false);
    };
    checkSavedCredentials();
  }, []);

  // ✨ Handle Tap on Lock-Screen / Banner Notification
  useEffect(() => {
    const responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response?.notification?.request?.content?.data;
      if (data && data.type === 'QR_DELIVERED' && data.orderId) {
        const orderObj = deliveredMapRef.current[data.orderId] || data.orderPayload;
        if (orderObj) {
          sendSellerDeliveredWhatsApp(orderObj);
        }
      }
    });

    return () => responseSub.remove();
  }, [currentShopName]);

  const handleLogin = async () => {
    const shopId = shopIdInput.trim();
    const pwd = passwordInput.trim();

    if (shopId === '' || pwd === '') {
      Alert.alert('Error', 'Shop ID aur Password dono daalna zaroori hai');
      return;
    }

    setIsLoggingIn(true);
    try {
      const shopDoc = await db.collection('shops').doc(shopId).get();

      if (!shopDoc.exists) {
        Alert.alert('Error', 'Ye Shop ID nahi mili!');
        setIsLoggingIn(false);
        return;
      }

      const shopData = shopDoc.data();
      if (shopData.password !== pwd) {
        Alert.alert('Error', 'Galat Password!');
        setIsLoggingIn(false);
        return;
      }

      const fetchedShopName = shopData.shopName || shopId;
      await AsyncStorage.setItem('shopId', shopId);
      await AsyncStorage.setItem('shopName', fetchedShopName);
      
      try {
        const pushToken = await registerForPushNotificationsAsync();
        if (pushToken) {
          await db.collection('shops').doc(shopId).set(
            { expoPushToken: pushToken },
            { merge: true }
          );
        }
      } catch (tokenError) {
        console.log("Token Error:", tokenError);
      }
      
      setCurrentShopId(shopId);
      setCurrentShopName(fetchedShopName);
      
      Alert.alert('Login Successful! ✅', `Welcome, ${fetchedShopName}`);

    } catch (e) {
      Alert.alert('Asli Error 👇', e.message || 'Kuch galat ho gaya');
    }
    setIsLoggingIn(false);
  };

  const handleLogout = async () => {
    try {
      await AsyncStorage.removeItem('shopId');
      await AsyncStorage.removeItem('shopName');
      setCurrentShopId(null);
      setCurrentShopName('');
      setShopIdInput('');
      setPasswordInput('');
      setOrders([]);
      setDeliveredAlerts([]);
      alertedDeliveredIdsRef.current.clear();
    } catch (e) {
      console.log('Logout Error', e);
    }
  };

  useEffect(() => {
    if (!currentShopId) return;

    const requestPermissions = async () => {
      const { status } = await Notifications.requestPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission required', 'Allow notifications for new orders!');
      }
    };
    requestPermissions();

    const unsubscribe = db.collection('orders')
      .where('shopId', '==', currentShopId)
      .orderBy('createdAt', 'desc')
      .limit(50)
      .onSnapshot((snapshot) => {
        let liveOrders = [];
        let pendingWaDeliveries = [];

        snapshot.forEach((doc) => {
          const data = doc.data();
          const orderObj = { id: doc.id, ...data };

          if (data.status === 'pending') {
            liveOrders.push(orderObj);
          }

          // ✨ Detect Orders Delivered via QR PIN awaiting Seller WhatsApp Receipt
          if (data.status === 'delivered' && data.waDeliveredSent === false) {
            pendingWaDeliveries.push(orderObj);
            deliveredMapRef.current[doc.id] = orderObj;

            if (!alertedDeliveredIdsRef.current.has(doc.id)) {
              alertedDeliveredIdsRef.current.add(doc.id);

              // Schedule High-Priority Lock-Screen Audio Notification (confirm.mp3)
              Notifications.scheduleNotificationAsync({
                content: {
                  title: `Order Delivered ✅ • ${data.customerName || 'Customer'}`,
                  body: `PIN verified (#${doc.id.substring(0, 6).toUpperCase()}). Tap to send WhatsApp receipt!`,
                  sound: 'confirm.mp3',
                  priority: Notifications.AndroidNotificationPriority.MAX,
                  data: {
                    type: 'QR_DELIVERED',
                    orderId: doc.id,
                    orderPayload: orderObj,
                  },
                },
                trigger: Platform.OS === 'android'
                  ? { channelId: 'delivered-orders-v2', seconds: 1 }
                  : null,
              }).catch((err) => console.log('Notification schedule error:', err));
            }
          }
        });

        setOrders(liveOrders);
        setDeliveredAlerts(pendingWaDeliveries);
      });

    return () => unsubscribe();
  }, [currentShopId]);

  const openWebsiteDashboard = () => {
    const url = `https://bikripage.github.io/Online/dashboard.html?shop=${currentShopId}`;
    Linking.openURL(url).catch((err) => console.error(err));
  };

  const renderDeliveredSyncBanner = () => {
    if (!deliveredAlerts.length) return null;

    return (
      <View style={{ marginBottom: 8 }}>
        {deliveredAlerts.map((item) => (
          <View key={item.id} style={styles.deliveredCard}>
            <View style={styles.cardHeader}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={styles.deliveredSub}>PIN VERIFIED DELIVERY</Text>
                <Text style={styles.customerName}>{item.customerName || 'Customer'}</Text>
              </View>
              <Text style={styles.deliveredBadge}>DELIVERED</Text>
            </View>
            <Text style={styles.deliveredHint}>
              Order #{item.id.substring(0, 8).toUpperCase()} • ₹{item.totalAmount || 0}
            </Text>
            <TouchableOpacity
              style={styles.waSendBtn}
              onPress={() => sendSellerDeliveredWhatsApp(item)}
            >
              <Ionicons name="logo-whatsapp" size={18} color="white" style={{ marginRight: 8 }} />
              <Text style={styles.btnText}>Send Delivered WhatsApp</Text>
            </TouchableOpacity>
          </View>
        ))}
      </View>
    );
  };

  const renderItem = ({ item }) => (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.customerName}>{item.customerName}</Text>
        <Text style={styles.statusBadge}>NEW ORDER</Text>
      </View>
      <Text style={styles.price}>₹{item.totalAmount}</Text>
      <TouchableOpacity style={styles.actionBtn} onPress={openWebsiteDashboard}>
        <Text style={styles.btnText}>Manage on Website</Text>
      </TouchableOpacity>
    </View>
  );

  if (isCheckingLogin) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color="#2563EB" />
        <Text style={{ fontSize: 18, fontWeight: 'bold', marginTop: 15 }}>Loading BikriPage...</Text>
      </View>
    );
  }

  if (!currentShopId) {
    return (
      <View style={styles.loginContainer}>
        <Text style={styles.loginTitle}>BikriPage Alert</Text>
        <Text style={styles.loginSubtitle}>Login to receive live order alerts</Text>
        
        <TextInput
          style={styles.input}
          placeholder="Shop ID (e.g. netajijhadustore-3581)"
          placeholderTextColor="#888888"
          value={shopIdInput}
          onChangeText={setShopIdInput}
          autoCapitalize="none"
        />
        
        <View style={styles.passwordContainer}>
          <TextInput
            style={styles.passwordInput}
            placeholder="App Password"
            placeholderTextColor="#888888"
            value={passwordInput}
            onChangeText={setPasswordInput}
            secureTextEntry={!showPassword} 
            autoCapitalize="none"
          />
          <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeIcon}>
            <Ionicons name={showPassword ? "eye-off" : "eye"} size={24} color="#888888" />
          </TouchableOpacity>
        </View>

        <TouchableOpacity 
          style={[styles.loginBtn, isLoggingIn && {backgroundColor: '#60A5FA'}]} 
          onPress={handleLogin}
          disabled={isLoggingIn}
        >
          {isLoggingIn ? (
            <ActivityIndicator color="white" />
          ) : (
            <Text style={styles.loginBtnText}>Secure Login</Text>
          )}
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>BikriPage Alert</Text>
          <Text style={styles.shopNameText}>{currentShopName}</Text> 
        </View>
        
        <View style={styles.headerRightControls}>
          <TouchableOpacity onPress={handleLogout} style={styles.logoutBtn}>
            <Text style={styles.logoutText}>Logout</Text>
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        data={orders}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        ListHeaderComponent={renderDeliveredSyncBanner}
        contentContainerStyle={{ padding: 16 }}
        ListEmptyComponent={
          deliveredAlerts.length === 0 ? (
            <View style={{alignItems: 'center', marginTop: 50}}>
              <Text style={{fontSize: 16, color: 'gray', fontWeight: 'bold'}}>No New Orders</Text>
              <Text style={{fontSize: 12, color: 'gray', marginTop: 5}}>All clear! Waiting for new customers...</Text>
            </View>
          ) : null
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F2F2F7' },
  loginContainer: { flex: 1, backgroundColor: '#111827', justifyContent: 'center', padding: 20 },
  loginTitle: { color: 'white', fontSize: 32, fontWeight: 'bold', textAlign: 'center', marginBottom: 10 },
  loginSubtitle: { color: 'gray', fontSize: 16, textAlign: 'center', marginBottom: 40 },
  input: { backgroundColor: 'white', padding: 15, borderRadius: 10, fontSize: 16, marginBottom: 15, color: '#000' },
  passwordContainer: { flexDirection: 'row', backgroundColor: 'white', borderRadius: 10, marginBottom: 15, alignItems: 'center' },
  passwordInput: { flex: 1, padding: 15, fontSize: 16, color: '#000' },
  eyeIcon: { padding: 15 },
  loginBtn: { backgroundColor: '#2563EB', padding: 15, borderRadius: 10, alignItems: 'center', marginTop: 10 },
  loginBtnText: { color: 'white', fontSize: 16, fontWeight: 'bold' },
  header: { backgroundColor: '#111827', padding: 20, paddingTop: 50, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerTitle: { color: 'white', fontSize: 18, fontWeight: 'bold' },
  shopNameText: { color: '#10B981', fontSize: 14, fontWeight: 'bold', marginTop: 4, textTransform: 'uppercase' },
  headerRightControls: { flexDirection: 'row', alignItems: 'center' },
  logoutBtn: { backgroundColor: '#EF4444', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 5 },
  logoutText: { color: 'white', fontWeight: 'bold', fontSize: 12 },
  card: { backgroundColor: 'white', padding: 15, borderRadius: 15, marginBottom: 15, shadowColor: '#000', shadowOffset: {width: 0, height: 2}, shadowOpacity: 0.1, shadowRadius: 4, elevation: 3, borderLeftWidth: 5, borderLeftColor: '#2563EB' },
  deliveredCard: { backgroundColor: '#ECFDF5', padding: 15, borderRadius: 15, marginBottom: 14, shadowColor: '#000', shadowOffset: {width: 0, height: 2}, shadowOpacity: 0.08, shadowRadius: 4, elevation: 3, borderLeftWidth: 5, borderLeftColor: '#16A34A', borderWidth: 1, borderColor: '#BBF7D0' },
  deliveredSub: { fontSize: 10, fontWeight: '900', color: '#059669', letterSpacing: 0.8, marginBottom: 2 },
  deliveredBadge: { backgroundColor: '#DCFCE7', color: '#15803D', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, fontSize: 10, fontWeight: 'bold', overflow: 'hidden' },
  deliveredHint: { fontSize: 13, fontWeight: '700', color: '#065F46', marginBottom: 12 },
  waSendBtn: { backgroundColor: '#16A34A', padding: 13, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  customerName: { fontSize: 16, fontWeight: 'bold', color: '#111827' },
  statusBadge: { backgroundColor: '#E0E7FF', color: '#2563EB', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 5, fontSize: 10, fontWeight: 'bold', overflow: 'hidden' },
  price: { fontSize: 22, fontWeight: '900', color: '#16A34A', marginBottom: 15 },
  actionBtn: { backgroundColor: '#111827', padding: 14, borderRadius: 10, alignItems: 'center' },
  btnText: { color: 'white', fontWeight: 'bold', fontSize: 15 }
});
