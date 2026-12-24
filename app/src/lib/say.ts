import { Alert, Platform, ToastAndroid } from 'react-native';

/** A passing remark that needs no answer. */
export const say = (text: string): void => (Platform.OS === 'android' ? ToastAndroid.show(text, ToastAndroid.LONG) : Alert.alert(text));
