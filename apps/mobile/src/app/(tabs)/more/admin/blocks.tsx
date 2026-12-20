import { useLocalSearchParams } from 'expo-router';
import { BlockEditorScreen } from '@/admin-types/blocks/block-editor-screen';

/** Full screen: the block editor for a block content field (gem 0.8). */
export default function BlocksEditorRoute() {
  const { request } = useLocalSearchParams<{ request: string }>();
  return <BlockEditorScreen request={request} />;
}
