import mongoose from 'mongoose'

/** How a TaskFlow account was created. Google sign-in arrives in Milestone 4. */
export type AuthProvider = 'local' | 'google'

/** The stored shape of a TaskFlow user (timestamps are added by Mongoose). */
export interface IUser {
  displayName: string
  email: string
  /** Argon2id hash — never plaintext, never selected by default. */
  passwordHash?: string
  provider: AuthProvider
  /** Google's subject ID; present only for Google-created accounts. */
  googleId?: string
  createdAt: Date
  updatedAt: Date
}

export type UserDocument = mongoose.HydratedDocument<IUser>

const userSchema = new mongoose.Schema<IUser>(
  {
    displayName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 64,
    },
    email: {
      type: String,
      required: true,
      // Database-level uniqueness: the authority for "one account per email".
      // Combined with lowercase/trim below, case variants collide too.
      unique: true,
      trim: true,
      // Storage backstop: the value stays normalized even if a caller skips
      // the Zod validation layer. The length cap matches Zod's 254 (RFC 5321
      // maximum); email *format* is validated only by Zod, not here.
      lowercase: true,
      maxlength: 254,
    },
    passwordHash: {
      type: String,
      // Required for password accounts; a future Google account has no password.
      required: function (this: IUser) {
        return this.provider === 'local'
      },
      // Excluded from queries unless explicitly requested with "+passwordHash".
      select: false,
    },
    provider: {
      type: String,
      enum: ['local', 'google'],
      required: true,
      default: 'local',
    },
    googleId: {
      type: String,
      // One Google identity maps to at most one account (Milestone 4 will
      // rely on this). Sparse: local accounts have no googleId and must not
      // collide with each other.
      unique: true,
      sparse: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      // Defense in depth: even a document that explicitly selected the hash
      // (the login flow) can never serialize it into an API response.
      transform: (_doc, ret) => {
        delete ret.passwordHash
        return ret
      },
    },
  },
)

export const User = mongoose.model<IUser>('User', userSchema)
