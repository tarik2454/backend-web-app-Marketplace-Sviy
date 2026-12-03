import { Schema, Prop, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ collection: 'users', versionKey: false, timestamps: true })
export class User extends Document {
  @Prop({ required: true })
  name!: string;

  @Prop()
  full_name?: string;

  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email!: string;

  @Prop({ trim: true })
  phone?: string;

  @Prop({ type: Object })
  address?: { city?: string; street?: string; number?: string };

  @Prop({ required: true })
  password!: string;

  @Prop({ default: 'user' })
  role!: string;

  @Prop({ default: true })
  isActive!: boolean;

  @Prop({ default: 0, min: 0 })
  tokenVersion!: number;
}

export const UserSchema = SchemaFactory.createForClass(User);
