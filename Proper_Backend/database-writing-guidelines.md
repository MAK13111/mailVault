# Database Writing Guide (MongoDB + Mongoose)

This guide is about how to write database code, not how to design the data.

## Files and names

- One model per file in `models/`, such as `video.model.js`.
- Model: singular PascalCase (`Video`). Fields: camelCase (`videoUrl`).
- Booleans start with `is` or `has`. Dates end with `At`.

## Writing order

1. Imports
2. Sub-schemas
3. Schema fields
4. Schema options
5. Indexes
6. Hooks and methods
7. Model export

## Template

```js
import mongoose, { Schema } from "mongoose";

const videoSchema = new Schema(
  {
    title: {
      type: String,
      required: [true, "Title is required"],
      trim: true,
      maxlength: 120,
    },
    videoUrl: { type: String, required: true },
    views: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ["draft", "published"], default: "draft" },
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

videoSchema.index({ owner: 1, createdAt: -1 });

export const Video = mongoose.model("Video", videoSchema);
```

## Field rules

| Need | Use |
|---|---|
| Must be present | `required` |
| Starting value | `default` |
| Fixed choices | `enum` |
| Number limits | `min`, `max` |
| Text limits | `minlength`, `maxlength` |
| Clean text | `trim`, `lowercase` |
| No duplicates | `unique` (an index, not a validator) |
| Hide from queries | `select: false` |
| Link to another model | `Schema.Types.ObjectId` with `ref` |

## Relationships

- Embed small, limited data that is read together.
- Reference shared or growing data.
- Never let an array grow without limit (document limit 16 MB).
- Copy values that must keep history, such as price at purchase.

## Safe writes and reads

- Pick allowed fields. Never pass raw `req.body` to a query.
- Set `runValidators: true` on update queries.
- `updateOne` and `findOneAndUpdate` do not run `pre("save")` hooks. Change passwords only with `doc.save()`, or hash them in the service first.
- Use atomic updates, such as `$inc`. Use transactions when several documents must change together.
- Use `.lean()` for read-only queries, `.select()` to fetch only needed fields, and paginate lists.
- Index the fields you filter and sort by, and no more.
- Never store plain passwords or tokens, only their hashes.
