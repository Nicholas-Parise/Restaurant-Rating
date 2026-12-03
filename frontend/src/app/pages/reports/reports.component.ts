import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { RouterLink } from '@angular/router';

import { AuthDataService } from '../../_shared/auth-data.component';
import { ReportDataService } from '../../_shared/report-data.component';

import { ReportEntry } from '../../_shared/report-entry.model';
import { ReviewEntry } from '../../_shared/review-entry.model';
import { UserEntry } from '../../_shared/user-entry.model';

import { ReportCardComponent } from '../../report-card/report-card.component';
import { ReportCaseCardComponent } from '../../report-case-card/report-case-card.component';
import { ReviewCardComponent } from '../../review-card/review-card.component';

import { Meta, Title } from '@angular/platform-browser';
import { DOCUMENT } from '@angular/common';
import { Inject } from '@angular/core';

@Component({
  selector: 'app-reports',
  imports: [CommonModule, RouterLink, ReportCaseCardComponent, ReportCardComponent,ReviewCardComponent],
  templateUrl: './reports.component.html',
  styleUrl: './reports.component.css',
   standalone: true
})
export class ReportsComponent implements OnInit {

  constructor(private router: Router,
    private route: ActivatedRoute,
    private authDataService: AuthDataService,
    private reportDataService: ReportDataService,
    private title: Title,
    private meta: Meta,
    @Inject(DOCUMENT) private document: Document
  ) { }
  LoggedIn: boolean = false;

  private reportSubscription = new Subscription();
  reports: ReportEntry[];

  reviews: ReviewEntry | null;
  users: UserEntry | null;

  target_type: string | null;
  target_id: string | number | null;

  mode: 'overview' | 'users' | 'reviews' = 'overview';

  ngOnDestroy(): void {
    this.reportSubscription.unsubscribe();
  }

  ngOnInit(): void {
    this.setSEO();
    
    this.reportSubscription = this.reportDataService.reportSubject.subscribe(reports => {
      this.reports = reports;
      this.reviews = this.reportDataService.reviewEntry;
      this.users = this.reportDataService.userEntry;
    });


    this.route.paramMap.subscribe(params => {
      this.target_type = params.get('target_type');
      this.target_id = params.get('target_id');

      this.authDataService.getIsLoggedIn().then(isLoggedIn => {

        this.LoggedIn = isLoggedIn;

        if (isLoggedIn && this.authDataService.getIsMod()) {
          if (this.target_type == "user" && this.target_id) {
            this.reportDataService.getUser(this.target_id);
            this.mode = 'users';
          } else if (this.target_type == "review" && this.target_id) {
            this.reportDataService.getReview(this.target_id);
            this.mode = 'reviews';
          } else {
            this.reportDataService.get();
            this.mode = 'overview';
          }
        } else {
          this.router.navigate(['/']);
        }
      });
    });
  }


dismiss(report:ReportEntry):void{
  this.reportDataService.dismiss(report);
  this.router.navigate(['/reports']);
}


ban(users: UserEntry):void{
  this.reportDataService.banUser(users.username);
  this.router.navigate(['/reports']);
}


remove(review:ReviewEntry):void{
  this.reportDataService.removeReview(review.id);
  this.router.navigate(['/reports']);
}



  setSEO(){

    const url = `https://deglazd.com/reports`;

    const description =
        `Reports Admin Console for Deglazd`;

    // title
    this.title.setTitle(
        `Reports Admin Console | Deglazd`
    );

    // description
    this.meta.updateTag({
        name: 'description',
        content: description
    });

    // OpenGraph
    this.meta.updateTag({
        property: 'og:title',
        content: `Reports Admin Console | Deglazd`
    });

    this.meta.updateTag({
        property: 'og:description',
        content: description
    });

    this.meta.updateTag({
        property: 'og:url',
        content: url
    });

    this.meta.updateTag({
        property: 'og:type',
        content: 'website'
    });
    /*
    if (user.picture) {
        this.meta.updateTag({
        property: 'og:image',
        content: user.picture
        });
    }
    */

    // canonical
    let link: HTMLLinkElement =
        this.document.querySelector("link[rel='canonical']") ||
        this.document.createElement('link');

    link.setAttribute('rel', 'canonical');
    link.setAttribute('href', url);

    this.document.head.appendChild(link);
    }









}
