import { Tabs } from 'expo-router';
import { House, Layers, ListTodo, MessageCircle, Plus, type LucideIcon } from 'lucide-react-native';
import { View } from 'react-native';
import { font, useTheme } from '@/lib/theme';
import { Boundary } from '@/ui/boundary';

export default function TabsLayout() {
  const t = useTheme();
  const icon = (Icon: LucideIcon) => function TabIcon({ color, focused }: { color: import('react-native').ColorValue; focused: boolean }) { return <Icon color={color as string} size={23} strokeWidth={focused ? 2.2 : 1.7} />; };
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: t.accent, tabBarInactiveTintColor: t.faint, tabBarHideOnKeyboard: true, tabBarLabelStyle: { fontFamily: font.medium, fontSize: 12 }, tabBarStyle: { backgroundColor: t.paper, borderTopColor: t.line, elevation: 0 }, sceneStyle: { backgroundColor: t.paper } }}
      screenLayout={({ children, route }) => <Boundary where={route.name}>{children}</Boundary>}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon(House) }} />
      <Tabs.Screen name="memory" options={{ title: 'Memory', tabBarIcon: icon(Layers) }} />
      <Tabs.Screen name="capture" options={{ title: 'Capture', tabBarIcon: () => <View style={{ width: 46, height: 30, borderRadius: 15, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}><Plus color={t.onAccent} size={21} strokeWidth={2.4} /></View> }} />
      <Tabs.Screen name="tasks" options={{ title: 'Tasks', tabBarIcon: icon(ListTodo) }} />
      <Tabs.Screen name="assistant" options={{ title: 'Assistant', tabBarIcon: icon(MessageCircle) }} />
    </Tabs>
  );
}
