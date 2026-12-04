---
name: mongoose-patterns
version: 1.1.0
description: "MongoDB + Mongoose ODM patterns — typed schemas, compound indexes, lean read queries, aggregations, NoSQL operator injection guards (sanitizeFilter), password select:false stripping, and Mongoose 8/9 async middleware. Invoke when writing Mongoose models, queries, or aggregations."
---

# Mongoose Patterns — MongoDB ODM

**ALWAYS invoke when writing Mongoose schemas, queries, or aggregations.**

## Schema Pattern

```typescript
import mongoose, { Schema, model, type InferSchemaType } from 'mongoose';

// Defense in depth against MongoDB query-operator injection ($ne, $gt, $where)
mongoose.set('sanitizeFilter', true);

const userSchema = new Schema({
  name: { type: String, required: true, trim: true, minlength: 2 },
  email: { type: String, required: true, unique: true, lowercase: true, index: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['admin', 'user', 'moderator'] as const, default: 'user' },
  profile: {
    avatar: String,
    bio: { type: String, maxlength: 500 },
  },
  tags: [{ type: String, index: true }],
  isActive: { type: Boolean, default: true, index: true },
}, {
  timestamps: true,         // createdAt, updatedAt
  toJSON: {
    virtuals: true,
    transform: (_, ret) => {
      delete ret.__v;
      delete ret.passwordHash;
      return ret;
    },
  },
});

// Compound index
userSchema.index({ email: 1, isActive: 1 });
// Text index for search
userSchema.index({ name: 'text', 'profile.bio': 'text' });

type IUser = InferSchemaType<typeof userSchema>;
export const User = model('User', userSchema);
```

## Query Patterns

```typescript
// Pagination
async function paginate(page: number, limit: number) {
  const [items, total] = await Promise.all([
    User.find({ isActive: true }).skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments({ isActive: true }),
  ]);
  return { items, total, pages: Math.ceil(total / limit) };
}

// Aggregation
const stats = await User.aggregate([
  { $match: { isActive: true } },
  { $group: { _id: '$role', count: { $sum: 1 }, avgAge: { $avg: '$age' } } },
  { $sort: { count: -1 } },
]);
```

## Middleware

```typescript
// Pre-save: hash password with Argon2id (Mongoose 7–9 async hooks MUST NOT accept or call next())
import { hash } from '@node-rs/argon2';

userSchema.pre('save', async function () {
  if (!this.isModified('passwordHash')) return;
  this.passwordHash = await hash(this.passwordHash, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
});

// Pre-find: exclude inactive by default
userSchema.pre(/^find/, function () {
  this.where({ isActive: { $ne: false } });
});
```

## FORBIDDEN

1. **No indexes on queried fields** — always index filter/sort fields
2. **`find()` without `.lean()`** for read-only — wastes memory
3. **Unbounded queries** — always `.limit()`
4. **N+1 queries** — use `.populate()` or aggregation `$lookup`
5. **String IDs without casting** — use `new Types.ObjectId(id)`
