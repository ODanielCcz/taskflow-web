export type MemberRole = 'EDITOR' | 'VIEWER';
export type ProjectRole = 'OWNER' | MemberRole;

export interface SharedProject {
  capabilities?: { manageMembers: boolean; invite: boolean };
  id: string;
  name: string;
  archived: boolean;
  role: ProjectRole;
}

export interface Member {
  capabilities?: { manage: boolean; leave: boolean };
  id: string;
  name: string;
  role: ProjectRole;
}

export interface InvitationDraft {
  email: string;
  role: MemberRole;
}

interface Invitation {
  id: string;
  expiresAt: string;
}

export interface SentInvitation extends Invitation, InvitationDraft {}

export interface ReceivedInvitation extends Invitation {
  projectId: string;
  projectName: string;
  ownerName: string;
  role: MemberRole;
}
