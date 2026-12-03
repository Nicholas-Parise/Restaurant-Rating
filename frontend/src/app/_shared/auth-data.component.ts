import { inject, Injectable, PLATFORM_ID } from '@angular/core';
import { throwError, Observable, Subject } from 'rxjs';
import { catchError, tap } from 'rxjs/operators';
import { UserEntry } from './user-entry.model';
import { ApiService } from './api.service';
import { isPlatformBrowser } from '@angular/common';

@Injectable({
  providedIn: 'root'
})

export class AuthDataService {

  constructor(private api: ApiService) {}

  isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private loggedin: boolean | null = null;
  private userEntry: UserEntry | null;
  private loginCheckPromise: Promise<boolean> | null = null;

  loginSubject = new Subject<UserEntry|null>();

  PostRegister(username: String, password: String, email: String): Observable<any> {

    var sendData = { "username": username, "password": password, "email": email };

    return this.api.post<any>(`auth/register`, sendData).pipe(
      catchError((error) => {
        return throwError(() => error);
      })
    );
  }

  PostRegisterPayload(payload: any): Observable<any> {

    return this.api.post<any>(`auth/register`, payload).pipe(
      catchError((error) => {
        return throwError(() => error);
      })
    );
  }

  PostLogin(password: String, email: String): Observable<any> {
    const sendData = { "password": password, "email": email };

    return this.api.post<any>(`auth/login`, sendData).pipe(
      tap(response => {
        if (!this.api.USE_COOKIES && response.token) {
          console.log("saved token")
          localStorage.setItem('authToken', response.token);
        }
        this.loggedin = true;
        this.userEntry = response;
        // let things know we are logged in now
        this.loginSubject.next(this.userEntry);
      }),
      catchError((error) => {
        return throwError(() => error);
      })
    );
  }

    forgot(email: String): Observable<any> {
    const sendData = { "email": email };
    return this.api.post<any>(`auth/forgot-password`, sendData).pipe(
      tap(response => {}),
      catchError((error) => {
        return throwError(() => error);
      })
    );
  }

    reset(sendData: any): Observable<any> {
    return this.api.post<any>(`auth/reset-password`, sendData).pipe(
      tap(response => {}),
      catchError((error) => {
        return throwError(() => error);
      })
    );
  }


  signOut(): void {
    this.api.post<{ message: string }>(`auth/logout`, null).subscribe((jsonData) => {
      console.log(jsonData);
    })
    localStorage.removeItem("authToken");
    this.loggedin = false;
    this.userEntry = null;
    this.loginCheckPromise = null;
    this.loginSubject.next(null);
  }


  async getIsLoggedIn(): Promise<boolean> {

    if (this.loggedin !== null) {
      return this.loggedin;
    }

    if(this.loginCheckPromise){
      return this.loginCheckPromise;
    }

    if (!this.isBrowser) return false;

    console.log("contacting server (valid account)");

    this.loginCheckPromise = this.api
      .get<any>(`auth/me`)
      .toPromise()
      .then(response => {

        this.loggedin = true;
        this.userEntry = response;
        return true;
      })
      .catch(() => {
        this.loggedin = false;
        return false;
      })
      .finally(() => {
        // allow future refresh if needed
        this.loginCheckPromise = null;
      });

    return this.loginCheckPromise;
  }


  getIsValidUsername(username: null | string) {

    return this.api.get<{ message: string }>(`auth/username/${username}`).pipe(
      catchError((error) => {
        return throwError(() => error);
      })
    );
  }


  getUsername(): string | null{
    if (!this.userEntry) {
      return null;
    }
    return this.userEntry?.username;
  }

  getPicture(): string | null{
     if (!this.userEntry) {
      return null;
    }
    return this.userEntry?.picture;
  }

  getUserEntry(): UserEntry | null{
     if (!this.userEntry) {
      return null;
    }
    return this.userEntry;
  }

  getIsMod(): boolean{
    return (this.userEntry?.permissions == "admin" || this.userEntry?.permissions == "moderator");
  }




}
