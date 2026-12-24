import { useRouter } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { getRepo } from '@/lib/app';
import { useQuery } from '@/lib/hooks';
import { confirm, Empty, IconButton, Row, Screen } from '@/ui/kit';
import { when } from '@/ui/parts';

export default function Conversations() {
  const router = useRouter(), rows = useQuery((r) => r.list('conversation', '1=1', [], 'ORDER BY updated_at DESC LIMIT 300'), ['conversation']);
  return (
    <Screen title="Conversations">
      {rows?.map((c, i) => <Row key={c.id} first={!i} title={c.title || 'Conversation'} lines={2} detail={when(c.updated_at ?? c.created_at)} onPress={() => router.push(`/chat/${c.id}`)}
        right={<IconButton icon={Trash2} label={`Delete ${c.title}`} tone="faint" size={19} onPress={() => void confirm('Delete this conversation?', 'The questions and answers are removed for good. Your saved items stay.', 'Delete').then((y) => (y ? getRepo().remove('conversation', c.id) : undefined))} />} />)}
      {rows && !rows.length && <Empty title="No conversations yet" text="Questions you ask the assistant are kept here until you delete them." />}
    </Screen>
  );
}
