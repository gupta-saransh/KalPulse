import { z } from "zod";

// The security policy forbids generated code. Zod tries it as each schema is created,
// so this file must be imported before any file that defines one.
z.config({ jitless: true });
