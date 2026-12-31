import { Component, type ReactNode } from 'react';
import { View } from 'react-native';
import { trouble } from '@/lib/app';
import { space, useTheme } from '@/lib/theme';
import { Button, T } from './kit';

/** Keeps a mistake on one screen from closing the app. Saved data is not involved: a write either finished or never happened. */
export class Boundary extends Component<{ where: string; onLeave?: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { trouble(`screen ${this.props.where}`, e); }
  render() {
    if (!this.state.failed) return this.props.children;
    return <Sorry onRetry={() => this.setState({ failed: false })} onLeave={this.props.onLeave} />;
  }
}
export function Sorry({ onRetry, onLeave }: { onRetry: () => unknown; onLeave?: () => void }) {
  const t = useTheme();
  return (
    <View testID="sorry" style={{ flex: 1, justifyContent: 'center', padding: space.xl, gap: space.m, backgroundColor: t.paper }}>
      <T as="title">This screen stopped working</T>
      <T tone="soft">What you saved is safe. The problem is noted under Settings, How it is running.</T>
      <Button title="Try again" onPress={onRetry} />
      {onLeave && <Button title="Go back" kind="quiet" onPress={onLeave} />}
    </View>
  );
}
