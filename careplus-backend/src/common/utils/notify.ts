import { NotificationType, Prisma } from "@prisma/client";
import { prisma } from "@config/prisma";
import { logger } from "@config/logger";

interface NotifyInput {
  userId: string;
  notificationType: NotificationType;
  title: string;
  message: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
}

export async function notifyUser(
  input: NotifyInput,
  _tx?: Prisma.TransactionClient | typeof prisma
): Promise<void> {
  try {
    // Isolate notification creation using standalone prisma client so that notification
    // failures/FK issues never poison the caller's clinical transaction.
    await prisma.notification.create({
      data: {
        userId: input.userId,
        notificationType: input.notificationType,
        title: input.title,
        message: input.message,
        relatedEntityType: input.relatedEntityType ?? null,
        relatedEntityId: input.relatedEntityId ?? null,
      },
    });
  } catch (error) {
    logger.warn({ error, userId: input.userId, notificationType: input.notificationType }, "Failed to create notification (best-effort)");
  }
}

/** Notify every active user holding one of the given roles. */
export async function notifyRoles(
  roles: string[],
  input: Omit<NotifyInput, "userId">,
  tx: Prisma.TransactionClient | typeof prisma = prisma
): Promise<void> {
  try {
    const users = await tx.user.findMany({
      where: { role: { in: roles as never }, isActive: true, deletedAt: null },
      select: { id: true },
    });
    await Promise.all(users.map((u) => notifyUser({ ...input, userId: u.id })));
  } catch (error) {
    logger.warn({ error, roles, notificationType: input.notificationType }, "Failed to create role notifications (best-effort)");
  }
}
