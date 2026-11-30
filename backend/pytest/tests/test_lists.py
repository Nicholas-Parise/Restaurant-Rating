import pytest
import requests as req
from time import sleep
import os
import json

domain = "http://local.deglazd.com:3000"
email = "test@deglazd.com"
password = "password123"

sleepTime = 0.8

##################  /lists  #########################

def test_create_list(setup_test_account, log_in, cleanup_test_account, cleanup_test_list):
    token = log_in

    sleep(sleepTime)
    res = req.post(
        domain+f"/lists/",
        headers={"Authorization": f"Bearer {token}"},
        json={"name":"Automated Test list"}
    )

    list_id = res.json()["list"]["id"]
    cleanup_test_list(token, list_id)

    assert res.status_code == 201

def test_get_lists(setup_test_account, setup_test_list, cleanup_test_account, cleanup_test_list):
    token, list_id = setup_test_list
    cleanup_test_list(token, list_id)

    sleep(sleepTime)
    res = req.get(
        domain+f"/lists/",
        headers={"Authorization": f"Bearer {token}"},
        json={"name":"Automated Test list"}
    )

    assert res.status_code == 200
    assert res.json()[0]["id"] == list_id

def test_get_list_by_id(setup_test_account, setup_test_list, cleanup_test_account, cleanup_test_list):
    token, list_id = setup_test_list
    cleanup_test_list(token, list_id)

    sleep(sleepTime)
    res = req.get(
        domain+f"/lists/{list_id}",
        headers={"Authorization": f"Bearer {token}"},
        json={"name":"Automated Test list"}
    )

    assert res.status_code == 200
    assert res.json()["list"]["id"] == list_id


def test_put_list(setup_test_account, setup_test_list, cleanup_test_account, cleanup_test_list):
    token, list_id = setup_test_list
    cleanup_test_list(token, list_id)

    rename = "My renamed list"

    sleep(sleepTime)
    res = req.put(
        domain+f"/lists/{list_id}",
        headers={"Authorization": f"Bearer {token}"},
        json={"name":rename}
    )

    assert res.status_code == 200
    assert res.json()["list"]["id"] == list_id
    assert res.json()["list"]["name"] == rename

    sleep(sleepTime)
    res = req.get(
        domain+f"/lists/{list_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.json()["list"]["name"] == rename

def test_delete_list(setup_test_account, setup_test_list, cleanup_test_account):
    token, list_id = setup_test_list

    sleep(sleepTime)
    res = req.delete(
        domain+f"/lists/{list_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 200

    # check that the list no longer exists
    sleep(sleepTime)
    res = req.get(
        domain+f"/lists/{list_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 404

def test_delete_list_no_token(setup_test_account, setup_test_list, cleanup_test_account, cleanup_test_list):
    token, list_id = setup_test_list
    cleanup_test_list(token, list_id)

    sleep(sleepTime)
    res = req.delete(
        domain+f"/lists/{list_id}",
        # headers={"Authorization": f"Bearer {token}"}, no token
    )

    assert res.status_code == 401

    # check that the list still exists
    sleep(sleepTime)
    res = req.get(
        domain+f"/lists/{list_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 200

def test_delete_list_invalid_token(setup_test_account, setup_test_list, cleanup_test_account, cleanup_test_list):
    token, list_id = setup_test_list
    cleanup_test_list(token, list_id)

    sleep(sleepTime)
    res = req.delete(
        domain+f"/lists/{list_id}",
        headers={"Authorization": f"Bearer 101968319someRandom4148Token128"},
    )

    assert res.status_code == 401

    # check that the list still exists
    sleep(sleepTime)
    res = req.get(
        domain+f"/lists/{list_id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert res.status_code == 200