import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useAuth } from './AuthContext';
import { getSocket } from './socket';
import { colors } from './theme';
import { Loading } from './components/ui';

import LoginScreen from './screens/auth/LoginScreen';
import RegisterScreen from './screens/auth/RegisterScreen';
import VerifyScreen from './screens/auth/VerifyScreen';
import ForgotPasswordScreen from './screens/auth/ForgotPasswordScreen';
import HomeScreen from './screens/HomeScreen';
import ResultsScreen from './screens/rider/ResultsScreen';
import OfferDetailScreen from './screens/rider/OfferDetailScreen';
import DriverApplyScreen from './screens/driver/DriverApplyScreen';
import OfferRideScreen from './screens/driver/OfferRideScreen';
import ManageOfferScreen from './screens/driver/ManageOfferScreen';
import MyRidesScreen from './screens/MyRidesScreen';
import TripScreen from './screens/TripScreen';
import ChatScreen from './screens/ChatScreen';
import RateScreen from './screens/RateScreen';
import ReportScreen from './screens/ReportScreen';
import ProfileScreen from './screens/profile/ProfileScreen';
import EmergencyContactsScreen from './screens/profile/EmergencyContactsScreen';
import { AccountScreen, BlockedScreen, NotificationsScreen, StatsScreen, StudentIdScreen, UserProfileScreen } from './screens/profile/MiscScreens';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, primary: colors.primary, background: colors.bg } };
const icon = (emoji) => ({ focused }) => <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.5 }}>{emoji}</Text>;

function Tabs() {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const s = getSocket();
    const bump = () => setUnread((n) => n + 1);
    s?.on('notification', bump);
    return () => s?.off('notification', bump);
  }, []);
  return (
    <Tab.Navigator screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.primary }}>
      <Tab.Screen name="Home" component={HomeScreen} options={{ tabBarIcon: icon('🏠') }} />
      <Tab.Screen
        name="MyRidesTab"
        component={MyRidesScreen}
        options={{ title: 'My rides', tabBarIcon: icon('🚗'), tabBarBadge: unread || undefined }}
        listeners={{ tabPress: () => setUnread(0) }}
      />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ tabBarIcon: icon('👤') }} />
    </Tab.Navigator>
  );
}

function OnboardingContacts() {
  return <EmergencyContactsScreen onboarding />;
}

export default function Navigation() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;

  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator screenOptions={{ headerTintColor: colors.primary, headerBackTitle: 'Back' }}>
        {!user ? (
          <>
            <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Register" component={RegisterScreen} options={{ title: 'Create account' }} />
            <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} options={{ title: 'Reset password' }} />
          </>
        ) : !user.emailVerified || !user.phoneVerified ? (
          <Stack.Screen name="Verify" component={VerifyScreen} options={{ headerShown: false }} />
        ) : !user.emergencyContacts?.length ? (
          <Stack.Screen name="Onboarding" component={OnboardingContacts} options={{ headerShown: false }} />
        ) : (
          <>
            <Stack.Screen name="Main" component={Tabs} options={{ headerShown: false }} />
            <Stack.Screen name="Results" component={ResultsScreen} options={{ title: 'Available rides' }} />
            <Stack.Screen name="OfferDetail" component={OfferDetailScreen} options={{ title: 'Ride details' }} />
            <Stack.Screen name="OfferRide" component={OfferRideScreen} options={{ title: 'Offer a ride' }} />
            <Stack.Screen name="ManageOffer" component={ManageOfferScreen} options={{ title: 'Your ride' }} />
            <Stack.Screen name="DriverApply" component={DriverApplyScreen} options={{ title: 'Become a driver' }} />
            <Stack.Screen name="Trip" component={TripScreen} options={{ title: 'Trip' }} />
            <Stack.Screen name="Chat" component={ChatScreen} options={{ title: 'Chat' }} />
            <Stack.Screen name="Rate" component={RateScreen} options={{ title: 'Rate trip', presentation: 'modal' }} />
            <Stack.Screen name="Report" component={ReportScreen} options={{ title: 'Report user' }} />
            <Stack.Screen name="UserProfile" component={UserProfileScreen} options={{ title: 'Profile' }} />
            <Stack.Screen name="EmergencyContacts" component={EmergencyContactsScreen} options={{ title: 'Emergency contacts' }} />
            <Stack.Screen name="Notifications" component={NotificationsScreen} options={{ title: 'Notifications' }} />
            <Stack.Screen name="Stats" component={StatsScreen} options={{ title: 'Savings & earnings' }} />
            <Stack.Screen name="Blocked" component={BlockedScreen} options={{ title: 'Blocked users' }} />
            <Stack.Screen name="StudentId" component={StudentIdScreen} options={{ title: 'Student ID' }} />
            <Stack.Screen name="Account" component={AccountScreen} options={{ title: 'Password & account' }} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
