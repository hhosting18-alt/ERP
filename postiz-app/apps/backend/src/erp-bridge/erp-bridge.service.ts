import { ConflictException, Injectable } from '@nestjs/common';
import { Provider, Role } from '@prisma/client';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';

export interface BridgeMember {
  subject: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'USER';
}

export interface BridgeOrganizationState {
  name: string;
  active: boolean;
  archived: boolean;
  members: BridgeMember[];
}

// Reconciles one organization to the state the ERP sends. Idempotent: the ERP
// chooses the organization id, users are found by (GENERIC, subject), and the member
// list is replaced, so repeating a call changes nothing.
@Injectable()
export class ErpBridgeService {
  constructor(private _prisma: PrismaService) {}

  async applyOrganization(id: string, state: BridgeOrganizationState) {
    return this._prisma.$transaction(async (tx) => {
      const existing = await tx.organization.findUnique({ where: { id } });

      if (state.archived) {
        if (existing) {
          await tx.organization.update({
            where: { id },
            data: { deletedAt: existing.deletedAt ?? new Date() },
          });
          await tx.userOrganization.updateMany({
            where: { organizationId: id },
            data: { disabled: true },
          });
        }
        return { organizationId: id, members: [] };
      }

      if (existing) {
        await tx.organization.update({
          where: { id },
          data: { name: state.name, deletedAt: null },
        });
      } else {
        await tx.organization.create({
          data: {
            id,
            name: state.name,
            apiKey: AuthService.fixedEncryption(makeSecureId(20)),
            allowTrial: false,
            isTrailing: false,
          },
        });
      }

      if (!state.active) {
        await tx.userOrganization.updateMany({
          where: { organizationId: id },
          data: { disabled: true },
        });
        return { organizationId: id, members: [] };
      }

      const members: { subject: string; userId: string }[] = [];
      for (const member of state.members) {
        const email = member.email.toLowerCase();
        let user = await tx.user.findFirst({
          where: {
            providerName: Provider.GENERIC,
            providerId: member.subject,
            deletedAt: null,
          },
        });
        const taken = await tx.user.findFirst({
          where: {
            providerName: Provider.GENERIC,
            email,
            ...(user ? { id: { not: user.id } } : {}),
          },
          select: { id: true },
        });
        if (taken) {
          throw new ConflictException(
            `A different Postiz GENERIC account already uses the address of ERP user ${member.subject}`
          );
        }
        if (user) {
          if (
            user.email !== email ||
            user.name !== member.name ||
            !user.activated
          ) {
            user = await tx.user.update({
              where: { id: user.id },
              data: { email, name: member.name, activated: true },
            });
          }
        } else {
          user = await tx.user.create({
            data: {
              email,
              name: member.name,
              password: '',
              providerName: Provider.GENERIC,
              providerId: member.subject,
              timezone: 0,
              activated: true,
            },
          });
        }
        const role = member.role === 'ADMIN' ? Role.ADMIN : Role.USER;
        await tx.userOrganization.upsert({
          where: {
            userId_organizationId: { userId: user.id, organizationId: id },
          },
          create: { userId: user.id, organizationId: id, role },
          update: { role, disabled: false },
        });
        members.push({ subject: member.subject, userId: user.id });
      }

      await tx.userOrganization.deleteMany({
        where: {
          organizationId: id,
          userId: { notIn: members.map((m) => m.userId) },
        },
      });

      return { organizationId: id, members };
    });
  }
}
