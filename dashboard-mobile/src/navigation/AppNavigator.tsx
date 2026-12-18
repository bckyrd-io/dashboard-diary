import React, { ComponentType, useMemo } from 'react';
import { Text, View, TouchableOpacity, StyleSheet, Image } from 'react-native';
import {
  createDrawerNavigator,
  DrawerContentComponentProps,
  DrawerContentScrollView,
  DrawerItem,
} from '@react-navigation/drawer';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import DashboardScreen from '../screens/DashboardScreen';
import ItemsScreen from '../screens/ItemsScreen';
import ItemDetailScreen from '../screens/ItemDetailScreen';
import AddItemScreen from '../screens/AddItemScreen';
import BranchesScreen from '../screens/BranchesScreen';
import BranchStockScreen from '../screens/BranchStockScreen';
import AddBranchScreen from '../screens/AddBranchScreen';
import CheckoutScreen from '../screens/CheckoutScreen';
import PaymentScreen from '../screens/PaymentScreen';
import ScannerScreen from '../screens/ScannerScreen';
import EventDetailScreen from '../screens/EventDetailScreen';
import ScheduleScreen from '../screens/ScheduleScreen';
import UsersScreen from '../screens/UsersScreen';
import AddUserScreen from '../screens/AddUserScreen';
import EditUserScreen from '../screens/EditUserScreen';
import StaffScreen from '../screens/StaffScreen';
import StaffActivityScreen from '../screens/StaffActivityScreen';
import LoginScreen from '../screens/LoginScreen';
import LandingScreen from '../screens/LandingScreen';
import ConfigScreen from '../screens/ConfigScreen';
import SettingsScreen from '../screens/SettingsScreen';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';
import { Theme } from '../constants/Theme';
import {
  BarChart3,
  Building,
  CalendarDays,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Settings,
  Tag,
  Users,
  PanelLeft,
  NotebookIcon,
  BellDot,
} from 'lucide-react-native';


const Drawer = createDrawerNavigator();
const Stack = createNativeStackNavigator();

type NavItem = {
  name: string;
  label: string;
  component: ComponentType<any>;
  Icon: ComponentType<{ size?: number; color?: string }>;
};

// Every role (admin, Cashier) gets the SAME full menu.
// Data-level scoping still applies: non-admin users only receive their own
// scoped data from the dashboard API, but the menu entries themselves are shared.
const menuItems: NavItem[] = [
  { name: 'Dashboard', label: 'Reports', component: DashboardScreen, Icon: LayoutDashboard },
  { name: 'Items', label: 'Items', component: ItemsScreen, Icon: Tag },
  { name: 'Checkout', label: 'Sales Checkout', component: CheckoutScreen, Icon: CreditCard },
  { name: 'Staff', label: 'Performance', component: StaffScreen, Icon: BarChart3 },
  { name: 'Schedule', label: 'Schedule Notification ', component: ScheduleScreen, Icon: BellDot},
  { name: 'Branches', label: 'Inventory Transfer', component: BranchesScreen, Icon: Building },
  { name: 'Users', label: 'Create Users', component: UsersScreen, Icon: Users },
  { name: 'Settings', label: 'Settings', component: SettingsScreen, Icon: Settings }
  
];

function DrawerMenu({
  logout,
  user,
  navigation,
}: DrawerContentComponentProps & { logout: () => void; user: { username: string; role: string } }) {
  const { version, brandName, brandLogo } = useBrand();
  const styles = useMemo(makeStyles, [version]);
  return (
    <DrawerContentScrollView
      style={{ backgroundColor: Theme.background }}
      contentContainerStyle={{ flex: 1, paddingTop: 8 }}
    >
      <View style={styles.drawerHeader}>
        {brandLogo ? (
          <Image source={{ uri: brandLogo }} style={styles.drawerLogo} resizeMode="cover" />
        ) : null}
        <Text style={styles.drawerTitle}>{brandName}</Text>
        <Text style={styles.drawerSub}>Mobile Retail Dashboard</Text>
      </View>
      {menuItems.map(({ name, label, Icon }) => (
        <DrawerItem
          key={name}
          label={label}
          icon={({ color }) => <Icon size={19} color={color} />}
          onPress={() => navigation.navigate(name)}
        />
      ))}
      <View style={styles.drawerFooter}>
        <View style={styles.footerRow}>
          <View style={styles.userAvatar}>
            <Text style={styles.userAvatarText}>{user.username[0]?.toUpperCase()}</Text>
          </View>
          <Text style={styles.userName} numberOfLines={1}>{user.username}</Text>
          <TouchableOpacity style={styles.logoutButton} onPress={logout}>
            <LogOut size={16} color="#fff" />
            <Text style={styles.logoutButtonText}>Logout</Text>
          </TouchableOpacity>
        </View>
      </View>
    </DrawerContentScrollView>
  );
}

function StoreDrawer({ logout, user }: { logout: () => void; user: { username: string; role: string } }) {
  return (
    <Drawer.Navigator
      drawerContent={(props) => (
        <DrawerMenu logout={logout} user={user} {...props} />
      )}
      screenOptions={({ navigation }) => ({
        headerShown: true,
        headerTitle: '',
        headerShadowVisible: false,
        headerStyle: { backgroundColor: Theme.muted },
        headerTintColor: Theme.foreground,
        headerStatusBarHeight: 0,
        headerLeft: () => (
          <TouchableOpacity onPress={() => navigation.toggleDrawer && navigation.toggleDrawer()} style={{ marginLeft: 12 }}>
            <PanelLeft size={24} color={Theme.foreground} />
          </TouchableOpacity>
        ),
        drawerType: 'front',
        drawerStyle: { width: 280, backgroundColor: Theme.background },
        drawerActiveTintColor: Theme.primary,
        drawerInactiveTintColor: '#4b5563',
        drawerActiveBackgroundColor: Theme.primaryLight,
        drawerLabelStyle: { fontSize: 14, fontWeight: '600', marginLeft: -12 },
        drawerItemStyle: { borderRadius: 6, marginHorizontal: 10, marginVertical: 2 },
      })}
    >
      {menuItems.map(({ name, component: Component, label }) => (
        <Drawer.Screen
          key={name}
          name={name}
          component={Component}
          options={{ title: label }}
        />
      ))}
    </Drawer.Navigator>
  );
}

export default function AppNavigator() {
  const { user, logout } = useAuth();

  if (!user) {
    return (
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Landing" component={LandingScreen} />
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="Config" component={ConfigScreen} />
      </Stack.Navigator>
    );
  }

  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Home">
        {() => <StoreDrawer logout={logout} user={{ username: user.username, role: user.role }} />}
      </Stack.Screen>
      {user.role === 'admin' && <Stack.Screen name="AddBranch" component={AddBranchScreen} />}
      {user.role === 'admin' && <Stack.Screen name="AddUser" component={AddUserScreen} />}
      {/* Edit is available to everyone: admins edit any user, cashiers their own */}
      <Stack.Screen name="EditUser" component={EditUserScreen} />
      <Stack.Screen name="ItemDetail" component={ItemDetailScreen} />
      <Stack.Screen name="BranchStock" component={BranchStockScreen} />
      <Stack.Screen name="AddItem" component={AddItemScreen} />
      <Stack.Screen name="Scanner" component={ScannerScreen} />
      <Stack.Screen name="EventDetail" component={EventDetailScreen} />
      <Stack.Screen name="PaymentScreen" component={PaymentScreen} />
      <Stack.Screen name="StaffActivity" component={StaffActivityScreen} />
    </Stack.Navigator>
  );
}

const makeStyles = () => StyleSheet.create({
  drawerHeader: {
    paddingHorizontal: 20, paddingVertical: 20,
    borderBottomWidth: 1, borderBottomColor: Theme.border, marginBottom: 8,
  },
  drawerLogo: { width: 48, height: 48, borderRadius: 8, marginBottom: 12 },
  drawerTitle: { fontSize: 18, fontWeight: 'bold', color: Theme.gray900 },
  drawerSub: { fontSize: 12, color: Theme.mutedForeground, marginTop: 4 },
  drawerFooter: {
    marginTop: 'auto',
    borderTopWidth: 1,
    borderTopColor: Theme.border,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  userAvatar: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: Theme.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  userAvatarText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  userName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
    color: Theme.foreground,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.destructive,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Theme.radius,
    gap: 6,
  },
  logoutButtonText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
});
