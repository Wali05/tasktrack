export interface PublicUser {
  id: string;
  email: string;
  name: string;
  createdAt: Date;
}

export interface AuthContext {
  user: PublicUser;
  sessionId: string;
}
