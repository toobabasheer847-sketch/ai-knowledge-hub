import { customType } from "drizzle-orm/pg-core";

export const vector1536 = customType<{
  data: number[];
  driverData: string;
}>({
  dataType: () => "vector(1536)",
  toDriver: (value) => {
    if (value.length !== 1536) {
      throw new Error("Expected an embedding with exactly 1536 dimensions.");
    }

    return `[${value.join(",")}]`;
  },
  fromDriver: (value) => value.slice(1, -1).split(",").map(Number),
});
