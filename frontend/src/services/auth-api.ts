import type { AuthResponse, User } from "../types/auth";
import { apiRequest } from "./api-client";

export const authApi = {
  async register(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<User> {
    const result = await apiRequest<AuthResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return result.user;
  },

  async login(input: {
    email: string;
    password: string;
  }): Promise<User> {
    const result = await apiRequest<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return result.user;
  },

  async me(): Promise<User> {
    const result = await apiRequest<AuthResponse>("/auth/me");
    return result.user;
  },

  logout(): Promise<void> {
    return apiRequest<void>("/auth/logout", { method: "POST" });
  },
};
