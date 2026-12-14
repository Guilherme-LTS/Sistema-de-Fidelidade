export type NotificationChannelName = "email" | "whatsapp" | "sms";

export interface ChannelMessage {
  id: string;
  recipientAddress: string;
  subject?: string | null;
  payload: Record<string, unknown>;
}

export interface ChannelDeliveryResult {
  id: string;
  success: boolean;
  retryable: boolean;
  providerMessageId?: string | null;
  error?: string | null;
}

export interface INotificationChannel {
  readonly channel: NotificationChannelName;
  isConfigured(): boolean;
  send(msg: ChannelMessage): Promise<ChannelDeliveryResult>;
  sendBatch?(msgs: ChannelMessage[]): Promise<ChannelDeliveryResult[]>;
}
