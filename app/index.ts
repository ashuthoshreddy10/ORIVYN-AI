import './src/lib/polyfill'; // first, before anything that needs random numbers
import './src/lib/background'; // tasks must be defined before the app is asked to run one
import 'expo-router/entry';
