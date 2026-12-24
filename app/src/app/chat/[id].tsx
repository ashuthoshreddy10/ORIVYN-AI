import { useLocalSearchParams } from 'expo-router';
import { Conversation } from '@/ui/conversation';
export default function Chat() { const { id } = useLocalSearchParams<{ id: string }>(); return <Conversation key={id} id={id} back />; }
