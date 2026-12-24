import type {
  InvitationDraft,
  Member,
  MemberRole,
  ReceivedInvitation,
  SentInvitation,
} from '../domain/membership';

export abstract class Collaboration {
  abstract members(projectId: string): Promise<Member[]>;
  abstract updateMember(projectId: string, userId: string, role: MemberRole): Promise<void>;
  abstract removeMember(projectId: string, userId: string): Promise<void>;
  abstract invitations(): Promise<ReceivedInvitation[]>;
  abstract invited(projectId: string): Promise<SentInvitation[]>;
  abstract invite(projectId: string, data: InvitationDraft): Promise<{ id: string }>;
  abstract accept(id: string): Promise<void>;
  abstract dismiss(id: string): Promise<void>;
}

/** El área que muestra el equipo decide cómo actualizar su catálogo. */
export abstract class MembershipChanges {
  abstract loadProjects(): Promise<void>;
}
