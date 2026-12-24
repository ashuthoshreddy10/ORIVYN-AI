import { useLocalSearchParams } from 'expo-router';
import { Conversation } from '@/ui/conversation';
/** An earlier conversation, or `/chat/new?about=<item>` for questions about one saved item. */
export default function Chat() { const { id, about } = useLocalSearchParams<{ id: string; about?: string }>(); return <Conversation key={id} id={id === 'new' ? null : id} about={about ?? null} back />; }
