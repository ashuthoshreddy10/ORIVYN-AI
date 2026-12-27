import './src/lib/polyfill'; // first, before anything that needs random numbers
import './src/lib/background'; // tasks must be defined before the app is asked to run one
import { AppRegistry } from 'react-native';
import { untilQuiet } from './src/lib/voice';
import 'expo-router/entry';

// Android starts this when "Hey Orivy" is heard while the app sleeps.
AppRegistry.registerHeadlessTask('OrivyVoice', () => untilQuiet);
