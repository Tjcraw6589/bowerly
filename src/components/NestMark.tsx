import { Image } from 'react-native';

export function NestMark({ size = 72, testID }: { size?: number; testID?: string; color?: string; billColor?: string }) {
  return (
    <Image
      testID={testID}
      accessibilityLabel="Billfold Finch"
      source={require('../../assets/icon.png')}
      style={{ width: size, height: size, borderRadius: size * 0.5 }}
    />
  );
}
