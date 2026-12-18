// mobile/app/(tabs)/_layout.tsx
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Tabs } from 'expo-router';
import { Home, Wallet, Sparkles, PieChart, Settings } from 'lucide-react-native';
import { Colors, Shadow } from '../../src/theme/tokens';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: Colors.primary,
        tabBarInactiveTintColor: Colors.textMuted,
        tabBarStyle: styles.tabBar,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600', marginBottom: 4 },
      }}
    >
      <Tabs.Screen
        name="home"
        options={{ title: 'Home', tabBarIcon: ({ color, size }) => <Home color={color} size={size - 2} /> }}
      />
      <Tabs.Screen
        name="money"
        options={{ title: 'Money', tabBarIcon: ({ color, size }) => <Wallet color={color} size={size - 2} /> }}
      />
      <Tabs.Screen
        name="nemo"
        options={{
          title: 'Nemo',
          tabBarIcon: ({ focused }) => (
            <View style={[styles.nemoOrb, focused && styles.nemoOrbActive]}>
              <Sparkles color="#FFFFFF" size={22} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="budgets"
        options={{ title: 'Budgets', tabBarIcon: ({ color, size }) => <PieChart color={color} size={size - 2} /> }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: 'Settings', tabBarIcon: ({ color, size }) => <Settings color={color} size={size - 2} /> }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    height: 68,
    paddingTop: 6,
    backgroundColor: Colors.surface,
    borderTopColor: Colors.border,
    borderTopWidth: 1,
  },
  nemoOrb: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: Colors.heroDark,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
    ...Shadow.floating,
  },
  nemoOrbActive: { backgroundColor: Colors.primary },
});