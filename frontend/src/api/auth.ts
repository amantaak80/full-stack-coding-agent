import { z } from "zod";
import { request } from "./client";
import { meSchema, type Role } from "./schemas";

export const getMe = (signal?: AbortSignal) => request("auth/me/", meSchema, { signal });
export const logIn = (json: { username: string; password: string }) =>
  request("auth/login/", meSchema, { method: "POST", json });
export const signUp = (json: { username: string; password: string; role: Role }) =>
  request("auth/signup/", meSchema, { method: "POST", json });
export const logOut = () => request("auth/logout/", z.undefined(), { method: "POST" });
